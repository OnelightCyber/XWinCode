use base64::Engine;
use std::sync::OnceLock;

const MARK: &str = "XWinCode asset catalogs";

fn tool() -> String {
    let template = crate::xcode::ASSETS.replace("\r\n", "\n");
    include_str!("../scripts/actool.py").replace("\r\n", "\n").replace("@TEMPLATE@", &template)
}

pub fn prelude() -> &'static str {
    static SCRIPT: OnceLock<String> = OnceLock::new();
    SCRIPT.get_or_init(|| {
        let data = base64::engine::general_purpose::STANDARD.encode(tool());
        format!(
            r#"tool=$(swift -print-target-info 2>/dev/null | sed -n 's/.*"runtimeResourcePath" *: *"\(.*\)\/lib\/swift".*/\1/p')/bin/actool
if [ "$tool" != /bin/actool ] && command -v python3 >/dev/null && {{ [ ! -e "$tool" ] || grep -qs '{MARK}' "$tool"; }}; then
fresh=$(mktemp) && printf %s {data} | base64 -d > "$fresh"
if ! cmp -s "$fresh" "$tool"; then cp "$fresh" "$tool.new" 2>/dev/null && chmod 755 "$tool.new" && mv -f "$tool.new" "$tool"; fi
rm -f "$fresh"
fi
"#
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ships_a_complete_tool_that_fits_a_command_line() {
        let text = tool();
        assert!(text.starts_with("#!/usr/bin/env python3\n") && text.contains(MARK) && !text.contains("@TEMPLATE@"));
        assert!(text.contains("nonisolated enum XWinCodeAssets") && !text.contains('\r'));
        assert!(prelude().len() < 24_000, "{}", prelude().len());
    }
}
