#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    fn blob(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 }
    }

    pub fn run(data: &[u8], entropy: &[u8], protect: bool) -> Option<Vec<u8>> {
        let input = blob(data);
        let entropy = blob(entropy);
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        unsafe {
            let ok = if protect {
                CryptProtectData(&input, std::ptr::null(), &entropy, std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            } else {
                CryptUnprotectData(&input, std::ptr::null_mut(), &entropy, std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            };
            if ok == 0 || out.pbData.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(out.pbData.cast());
            Some(bytes)
        }
    }
}

#[cfg(windows)]
pub fn seal(data: &[u8], entropy: &[u8]) -> Option<Vec<u8>> {
    imp::run(data, entropy, true)
}

#[cfg(windows)]
pub fn open(data: &[u8], entropy: &[u8]) -> Option<Vec<u8>> {
    imp::run(data, entropy, false)
}

#[cfg(not(windows))]
pub fn seal(data: &[u8], _entropy: &[u8]) -> Option<Vec<u8>> {
    Some(data.to_vec())
}

#[cfg(not(windows))]
pub fn open(data: &[u8], _entropy: &[u8]) -> Option<Vec<u8>> {
    Some(data.to_vec())
}

#[cfg(test)]
mod tests {
    #[test]
    fn round_trips_and_binds_the_entropy() {
        let secret = b"sk-test-0123456789";
        let blob = super::seal(secret, b"one").unwrap();
        assert_eq!(super::open(&blob, b"one").unwrap(), secret);
        #[cfg(windows)]
        {
            assert!(!blob.windows(secret.len()).any(|w| w == secret));
            assert!(super::open(&blob, b"two").is_none());
        }
    }
}
