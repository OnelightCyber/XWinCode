use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2, ICoreWebView2Controller};
use webview2_com::{take_pwstr, CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler};
use windows_core::{HSTRING, PWSTR};

use crate::trust;

pub const PREFIX: &str = "canvas-web-";
const EVENT: &str = "canvas://web";
const MAX_PAGES: usize = 4;
const FRAME_GAP: Duration = Duration::from_millis(45);
const AGENT: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";

static NEXT: AtomicU32 = AtomicU32::new(1);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRequest {
    url: Option<String>,
    html: Option<String>,
    width: f64,
    height: f64,
    dark: bool,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PageInput {
    Tap { x: f64, y: f64 },
    Scroll { x: f64, y: f64, dx: f64, dy: f64 },
    Key { key: String, code: String, vk: u32, text: Option<String> },
}

#[derive(Clone, Serialize)]
struct PageFrame {
    id: u32,
    data: String,
}

pub fn allowed(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "data") || url.as_str() == "about:blank"
}

fn side(value: f64) -> u32 {
    if value.is_finite() {
        value.clamp(40.0, 2800.0).round() as u32
    } else {
        400
    }
}

fn send(page: &ICoreWebView2, method: &str, params: Value) {
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
    unsafe {
        let _ = page.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params.to_string()), &done);
    }
}

#[tauri::command]
pub async fn canvas_shot(window: WebviewWindow, x: f64, y: f64, width: f64, height: f64, scale: f64) -> Result<String, String> {
    let sane = |v: f64| v.is_finite() && (0.0..=8000.0).contains(&v);
    if window.label() != "main" || !sane(x) || !sane(y) || !sane(width) || !sane(height) || width < 8.0 || height < 8.0 {
        return Err("bad area".into());
    }
    let clip = json!({ "x": x, "y": y, "width": width, "height": height, "scale": if scale.is_finite() { scale.clamp(0.25, 3.0) } else { 1.0 } });
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    with_page(&window, move |page, _| {
        let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, reply| {
            let data = status.ok().and_then(|_| serde_json::from_str::<Value>(&reply).ok()).and_then(|v| v["data"].as_str().map(String::from));
            let _ = tx.send(data);
            Ok(())
        }));
        let params = json!({ "format": "jpeg", "quality": 84, "clip": clip });
        unsafe {
            let _ = page.CallDevToolsProtocolMethod(&HSTRING::from("Page.captureScreenshot"), &HSTRING::from(params.to_string()), &done);
        }
    })?;
    match tokio::time::timeout(Duration::from_secs(10), rx).await {
        Ok(Ok(Some(data))) => Ok(data),
        _ => Err("no picture".into()),
    }
}

fn with_page(window: &WebviewWindow, run: impl FnOnce(&ICoreWebView2, &ICoreWebView2Controller) + Send + 'static) -> Result<(), String> {
    window
        .with_webview(move |view| {
            let controller = view.controller();
            if let Ok(page) = unsafe { controller.CoreWebView2() } {
                run(&page, &controller);
            }
        })
        .map_err(|e| e.to_string())
}

fn stream(app: &AppHandle, page: &ICoreWebView2, id: u32) {
    let Ok(receiver) = (unsafe { page.GetDevToolsProtocolEventReceiver(&HSTRING::from("Page.screencastFrame")) }) else {
        return;
    };
    let app = app.clone();
    let handler = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut raw = PWSTR::null();
        unsafe { args.ParameterObjectAsJson(&mut raw)? };
        let Ok(Value::Object(mut frame)) = serde_json::from_str::<Value>(&take_pwstr(raw)) else {
            return Ok(());
        };
        let session = frame.get("sessionId").and_then(Value::as_i64).unwrap_or_default();
        if let Some(Value::String(data)) = frame.remove("data") {
            let _ = app.emit_to("main", EVENT, PageFrame { id, data });
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(FRAME_GAP).await;
            if let Some(window) = app.get_webview_window(&format!("{PREFIX}{id}")) {
                let _ = with_page(&window, move |page, _| send(page, "Page.screencastFrameAck", json!({ "sessionId": session })));
            }
        });
        Ok(())
    }));
    let mut token = 0;
    unsafe {
        let _ = receiver.add_DevToolsProtocolEventReceived(&handler, &mut token);
    }
}

fn resize(page: &ICoreWebView2, width: u32, height: u32) {
    send(page, "Emulation.setDeviceMetricsOverride", json!({ "width": width, "height": height, "deviceScaleFactor": 2, "mobile": true }));
    send(page, "Page.startScreencast", json!({ "format": "jpeg", "quality": 82, "maxWidth": width * 2, "maxHeight": height * 2, "everyNthFrame": 1 }));
}

fn load(page: &ICoreWebView2, url: Option<String>, html: Option<String>) {
    match (html, url) {
        (Some(html), _) => unsafe {
            let _ = page.NavigateToString(&HSTRING::from(html));
        },
        (None, Some(url)) => send(page, "Page.navigate", json!({ "url": url })),
        _ => {}
    }
}

fn checked(url: Option<String>) -> Result<Option<String>, String> {
    let Some(url) = url.filter(|u| !u.is_empty()) else {
        return Ok(None);
    };
    match Url::parse(&url) {
        Ok(parsed) if matches!(parsed.scheme(), "http" | "https") => Ok(Some(url)),
        _ => Err("badURL".into()),
    }
}

fn pages(app: &AppHandle) -> Vec<(u32, WebviewWindow)> {
    let mut found: Vec<(u32, WebviewWindow)> = app.webview_windows().into_iter().filter_map(|(label, w)| Some((label.strip_prefix(PREFIX)?.parse().ok()?, w))).collect();
    found.sort_by_key(|p| p.0);
    found
}

pub fn close_all(app: &AppHandle) {
    for (_, window) in pages(app) {
        let _ = window.destroy();
    }
}

#[tauri::command]
pub async fn canvas_web_open(app: AppHandle, root: String, request: PageRequest) -> Result<u32, String> {
    trust::require(&app, &root)?;
    let url = checked(request.url)?;
    let open = pages(&app);
    if open.len() >= MAX_PAGES {
        for (_, window) in open.iter().take(open.len() + 1 - MAX_PAGES) {
            let _ = window.destroy();
        }
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (width, height) = (side(request.width), side(request.height));
    let blank = Url::parse("about:blank").map_err(|e| e.to_string())?;
    let window = WebviewWindowBuilder::new(&app, format!("{PREFIX}{id}"), WebviewUrl::External(blank))
        .title("Preview")
        .inner_size(width as f64, height as f64)
        .visible(false)
        .focused(false)
        .focusable(false)
        .skip_taskbar(true)
        .decorations(false)
        .incognito(true)
        .user_agent(AGENT)
        .on_navigation(allowed)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .build()
        .map_err(|e| e.to_string())?;
    let (html, dark, handle) = (request.html, request.dark, app.clone());
    with_page(&window, move |page, controller| {
        unsafe {
            let _ = controller.SetIsVisible(true);
            if let Ok(settings) = page.Settings() {
                let _ = settings.SetAreDefaultScriptDialogsEnabled(false);
                let _ = settings.SetAreDevToolsEnabled(false);
            }
        }
        stream(&handle, page, id);
        send(page, "Page.enable", json!({}));
        send(page, "Emulation.setFocusEmulationEnabled", json!({ "enabled": true }));
        send(page, "Emulation.setTouchEmulationEnabled", json!({ "enabled": true }));
        send(page, "Emulation.setScrollbarsHidden", json!({ "hidden": true }));
        send(page, "Emulation.setEmulatedMedia", json!({ "features": [{ "name": "prefers-color-scheme", "value": if dark { "dark" } else { "light" } }] }));
        resize(page, width, height);
        load(page, url, html);
    })?;
    Ok(id)
}

fn page(app: &AppHandle, id: u32) -> Result<WebviewWindow, String> {
    app.get_webview_window(&format!("{PREFIX}{id}")).ok_or_else(|| "gone".into())
}

#[tauri::command]
pub async fn canvas_web_load(app: AppHandle, id: u32, url: Option<String>, html: Option<String>) -> Result<(), String> {
    let url = checked(url)?;
    with_page(&page(&app, id)?, move |page, _| load(page, url, html))
}

#[tauri::command]
pub async fn canvas_web_size(app: AppHandle, id: u32, width: f64, height: f64) -> Result<(), String> {
    with_page(&page(&app, id)?, move |page, _| resize(page, side(width), side(height)))
}

#[tauri::command]
pub async fn canvas_web_input(app: AppHandle, id: u32, input: PageInput) -> Result<(), String> {
    with_page(&page(&app, id)?, move |page, _| match input {
        PageInput::Tap { x, y } => {
            for kind in ["mousePressed", "mouseReleased"] {
                send(page, "Input.dispatchMouseEvent", json!({ "type": kind, "x": x, "y": y, "button": "left", "clickCount": 1 }));
            }
        }
        PageInput::Scroll { x, y, dx, dy } => send(page, "Input.dispatchMouseEvent", json!({ "type": "mouseWheel", "x": x, "y": y, "deltaX": dx, "deltaY": dy })),
        PageInput::Key { key, code, vk, text } => {
            let down = json!({ "type": if text.is_some() { "keyDown" } else { "rawKeyDown" }, "key": key, "code": code, "windowsVirtualKeyCode": vk, "text": text });
            send(page, "Input.dispatchKeyEvent", down);
            send(page, "Input.dispatchKeyEvent", json!({ "type": "keyUp", "key": key, "code": code, "windowsVirtualKeyCode": vk }));
        }
    })
}

#[tauri::command]
pub async fn canvas_web_close(app: AppHandle, id: u32) -> Result<(), String> {
    page(&app, id)?.destroy().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses_are_opened() {
        assert_eq!(checked(Some("https://swift.org".into())), Ok(Some("https://swift.org".into())));
        assert_eq!(checked(Some(String::new())), Ok(None));
        assert!(checked(Some("file:///c:/windows/win.ini".into())).is_err());
        assert!(checked(Some("tauri://localhost".into())).is_err());
        assert!(!allowed(&Url::parse("file:///c:/").unwrap()) && allowed(&Url::parse("about:blank").unwrap()));
    }

    #[test]
    fn sizes_stay_reasonable() {
        assert_eq!((side(393.4), side(0.0), side(1e9), side(f64::NAN)), (393, 40, 2800, 400));
    }
}
