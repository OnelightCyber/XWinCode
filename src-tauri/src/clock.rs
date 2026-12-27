use std::time::SystemTime;
use time::{format_description::well_known::Rfc3339, macros::format_description, OffsetDateTime, UtcOffset};

fn local(moment: SystemTime) -> OffsetDateTime {
    let utc = OffsetDateTime::from(moment);
    UtcOffset::local_offset_at(utc).map_or(utc, |offset| utc.to_offset(offset))
}

pub(crate) fn rfc3339(moment: SystemTime) -> String {
    local(moment).format(&Rfc3339).unwrap_or_default()
}

pub(crate) fn file_stamp(moment: SystemTime) -> String {
    local(moment)
        .format(format_description!("[year]-[month]-[day] at [hour].[minute].[second]"))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn dates_keep_the_same_instant() {
        let moment = SystemTime::UNIX_EPOCH + Duration::from_millis(1_798_376_400_250);
        let text = rfc3339(moment);
        let back = OffsetDateTime::parse(&text, &Rfc3339).unwrap();
        assert_eq!(SystemTime::from(back), moment);
    }

    #[test]
    fn file_stamps_are_valid_file_names() {
        let stamp = file_stamp(SystemTime::now());
        assert_eq!(stamp.len(), "2026-12-27 at 14.05.09".len());
        assert_eq!(&stamp[10..14], " at ");
        assert!(!stamp.contains([':', '/', '\\', '?', '*']));
    }
}
