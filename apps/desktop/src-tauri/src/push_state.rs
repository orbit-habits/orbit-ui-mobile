use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use std::{io::Write, path::Path};
use uuid::Uuid;

#[derive(Clone, Default)]
pub struct PushSession {
    pub account: Option<String>,
    restored: bool,
    startup_response: Option<(String, crate::push_action::Response)>,
}

impl PushSession {
    pub fn discard_unrestored_startup_response(&mut self) -> bool {
        if self.restored {
            return false;
        }
        self.restored = true;
        self.startup_response = None;
        true
    }

    pub fn suspend(&mut self, saved: &mut PushState, account: &str) -> Result<(), &'static str> {
        if self.account.as_deref() == Some(account) {
            self.account = None;
            self.restored = true;
            self.startup_response = None;
        }
        if saved.owner.as_deref() == Some(account) {
            if let Some(registration) = saved.registration.clone() {
                saved.stage(account.into(), registration)?;
            }
            saved.registration = None;
            saved.owner = None;
        }
        for pending in &mut saved.pending {
            if pending.owner == account {
                pending.revoke = true;
            }
        }
        Ok(())
    }
    pub fn owns(&self, saved: &PushState) -> bool {
        self.account.is_some() && self.account == saved.owner
    }

    pub fn restore(
        &mut self,
        account: Option<String>,
        saved: &PushState,
    ) -> Option<crate::push_action::Response> {
        self.account = account;
        self.account.as_ref()?;
        self.restored = true;
        self.startup_response.take().and_then(|(owner, url)| {
            (self.owns(saved) && self.account.as_deref() == Some(&owner)).then_some(url)
        })
    }

    #[cfg(any(target_os = "macos", test))]
    pub fn response(
        &mut self,
        saved: &PushState,
        payload: &str,
        done: bool,
    ) -> Option<crate::push_action::Response> {
        let destination = crate::push_action::apns_response(payload, done)?;
        self.respond(saved, destination)
    }

    pub fn respond(
        &mut self,
        saved: &PushState,
        destination: crate::push_action::Response,
    ) -> Option<crate::push_action::Response> {
        if self.owns(saved) {
            return Some(destination);
        }
        if !self.restored {
            if let Some(owner) = &saved.owner {
                self.startup_response = Some((owner.clone(), destination));
            }
        }
        None
    }

    #[cfg(any(windows, test))]
    pub fn windows_response(
        &mut self,
        saved: &PushState,
        payload: &str,
        done: bool,
    ) -> Option<crate::push_action::Response> {
        let notice: crate::push_action::WindowsNotice = match serde_json::from_str(payload) {
            Ok(notice) => notice,
            Err(_) => {
                eprintln!("Desktop push: dropped malformed Windows activation");
                return None;
            }
        };
        if saved.owner.as_deref() != Some(&notice.owner) {
            eprintln!("Desktop push: dropped a notification activation for another account");
            return None;
        }
        self.respond(saved, notice.reminder.response(done))
    }
}

#[cfg(any(windows, test))]
#[derive(Deserialize, Debug, PartialEq)]
pub struct RawNotice {
    pub title: String,
    pub body: Option<String>,
    #[serde(flatten)]
    pub reminder: crate::push_action::Reminder,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Registration {
    pub endpoint: String,
    #[serde(rename = "p256dh")]
    pub key_transport: String,
    #[serde(rename = "auth")]
    pub auth_secret: String,
    pub apns_topic: Option<String>,
    pub device_id: Uuid,
}

impl std::fmt::Debug for Registration {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Registration")
            .finish_non_exhaustive()
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub struct PendingRegistration {
    pub owner: String,
    pub registration: Registration,
    #[serde(default)]
    pub revoke: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushState {
    #[serde(default)]
    pub language: Option<String>,
    pub device_id: Uuid,
    #[serde(default)]
    pub push_secret: String,
    pub owner: Option<String>,
    pub registration: Option<Registration>,
    #[serde(default)]
    pub pending: Vec<PendingRegistration>,
}

impl PushState {
    pub fn stage(&mut self, owner: String, registration: Registration) -> Result<(), &'static str> {
        if !self
            .pending
            .iter()
            .any(|pending| pending.owner == owner && pending.registration == registration)
        {
            if self.pending.len() >= 8 {
                // WHY: revoke marks an uncertain endpoint still needing cleanup, so eviction loses retry state.
                return Err("Too many pending native registrations");
            }
            self.pending.push(PendingRegistration {
                owner,
                registration,
                revoke: false,
            });
        }
        Ok(())
    }

    pub fn commit(
        &mut self,
        owner: String,
        registration: Registration,
    ) -> Result<(), &'static str> {
        if !self
            .pending
            .iter()
            .any(|pending| pending.owner == owner && pending.registration == registration)
        {
            return Err("Native registration was not staged");
        }
        self.pending.retain(|pending| pending.owner != owner);
        self.owner = Some(owner);
        self.registration = Some(registration);
        Ok(())
    }
    pub fn load(path: &Path) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        match std::fs::read(path) {
            Ok(bytes) => match serde_json::from_slice::<Self>(&bytes) {
                Ok(mut state) => {
                    if state.push_secret.is_empty() {
                        let mut random = [0u8; 32];
                        getrandom::fill(&mut random)
                            .map_err(|_| "Cannot create native push secret")?;
                        state.push_secret = URL_SAFE_NO_PAD.encode(random);
                        state.save(path)?;
                    }
                    Ok(state)
                }
                Err(_) => {
                    eprintln!("Desktop push: corrupt settings moved aside");
                    let identity = serde_json::from_slice::<serde_json::Value>(&bytes)
                        .ok()
                        .and_then(|value| value.get("deviceId")?.as_str()?.parse().ok());
                    let timestamp = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)?
                        .as_nanos();
                    std::fs::rename(
                        path,
                        path.with_file_name(format!(
                            "push.corrupt-{timestamp}-{}.json",
                            Uuid::new_v4()
                        )),
                    )?;
                    Self::fresh(identity, path)
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Self::fresh(None, path),
            Err(error) => Err(error.into()),
        }
    }

    fn fresh(
        identity: Option<Uuid>,
        path: &Path,
    ) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let mut random = [0u8; 32];
        getrandom::fill(&mut random).map_err(|_| "Cannot create native push secret")?;
        let state = Self {
            language: None,
            device_id: identity.unwrap_or_else(Uuid::new_v4),
            push_secret: URL_SAFE_NO_PAD.encode(random),
            owner: None,
            registration: None,
            pending: Vec::new(),
        };
        state.save(path)?;
        Ok(state)
    }

    pub fn save(&self, path: &Path) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let directory = path.parent().ok_or("Missing push settings directory")?;
        std::fs::create_dir_all(directory)?;
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        #[cfg(windows)]
        protect_windows_file(file.path())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.as_file()
                .set_permissions(std::fs::Permissions::from_mode(0o600))?;
        }
        file.write_all(&serde_json::to_vec(self)?)?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    }

    pub fn registration(
        &self,
        endpoint: String,
        topic: &str,
        windows: bool,
    ) -> Result<Registration, &'static str> {
        let transport = if windows { "wns" } else { "apns" };
        if windows {
            let url = tauri::Url::parse(&endpoint).map_err(|_| "Invalid WNS endpoint")?;
            let host = url.host_str().ok_or("Missing WNS host")?;
            if url.scheme() != "https"
                || url.port_or_known_default() != Some(443)
                || !url.username().is_empty()
                || url.password().is_some()
                || url.fragment().is_some()
                || !(host == "notify.windows.com" || host.ends_with(".notify.windows.com"))
            {
                return Err("Invalid WNS endpoint");
            }
        } else if endpoint.is_empty()
            || !endpoint.bytes().all(|byte| byte.is_ascii_hexdigit())
            || !matches!(
                topic,
                "org.useorbit.desktop" | "org.useorbit.desktop.staging"
            )
        {
            return Err("Invalid APNs registration");
        }
        Ok(Registration {
            endpoint,
            key_transport: transport.into(),
            auth_secret: self.push_secret.clone(),
            apns_topic: (!windows).then(|| topic.into()),
            device_id: self.device_id,
        })
    }
}

#[cfg(windows)]
fn protect_windows_file(path: &Path) -> Result<(), std::io::Error> {
    use std::os::windows::ffi::OsStrExt;
    let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe extern "C" {
        fn orbit_push_protect_file(path: *const u16) -> bool;
    }
    if unsafe { orbit_push_protect_file(path.as_ptr()) } {
        Ok(())
    } else {
        Err(std::io::Error::other(
            "Cannot protect desktop push settings",
        ))
    }
}

pub fn launch_path(url: Option<&str>) -> String {
    let mut destination: tauri::Url = "https://app.useorbit.org/".parse().unwrap();
    if let Some(url) = url {
        destination
            .query_pairs_mut()
            .append_pair("notificationUrl", url);
    }
    format!(
        "/{}",
        destination
            .query()
            .map(|query| format!("?{query}"))
            .unwrap_or_default()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registration_wire_keys_and_bytes_stay_unchanged_and_debug_redacts_values() {
        let state = PushState {
            language: None,
            device_id: Uuid::from_u128(1),
            push_secret: "saved-install-secret".into(),
            owner: None,
            registration: None,
            pending: Vec::new(),
        };
        let registration = state
            .registration("abcd".into(), "org.useorbit.desktop", false)
            .unwrap();
        assert_eq!(
            serde_json::to_string(&registration).unwrap(),
            r#"{"endpoint":"abcd","p256dh":"apns","auth":"saved-install-secret","apnsTopic":"org.useorbit.desktop","deviceId":"00000000-0000-0000-0000-000000000001"}"#
        );
        assert!(!format!("{registration:?}").contains("abcd"));
        assert!(!format!("{registration:?}").contains("saved-install-secret"));
    }

    #[test]
    fn pending_registrations_are_bounded_without_losing_unconfirmed_revocations() {
        let directory = tempfile::tempdir().unwrap();
        let mut state = PushState::load(&directory.path().join("push.json")).unwrap();
        let registration = state
            .registration("abcd".into(), "org.useorbit.desktop", false)
            .unwrap();
        for index in 0..8 {
            state
                .stage(format!("account-{index}"), registration.clone())
                .unwrap();
        }
        assert_eq!(
            state.stage("overflow".into(), registration.clone()),
            Err("Too many pending native registrations")
        );
        state.pending[1].revoke = true;
        state.pending[3].revoke = true;
        assert_eq!(
            state.stage("replacement".into(), registration),
            Err("Too many pending native registrations")
        );
        assert_eq!(state.pending.len(), 8);
        assert!(state
            .pending
            .iter()
            .any(|pending| pending.owner == "account-1" && pending.revoke));
        assert!(state
            .pending
            .iter()
            .any(|pending| pending.owner == "account-3" && pending.revoke));
    }

    #[cfg(unix)]
    #[test]
    fn saved_push_settings_are_readable_only_by_the_owner() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        PushState::load(&path).unwrap();
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[test]
    fn corrupt_settings_are_quarantined_before_fresh_state_is_saved() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        let identity = Uuid::new_v4();
        let bytes = format!(r#"{{"deviceId":"{identity}","pending":"invalid"}}"#);
        std::fs::write(&path, &bytes).unwrap();
        let fresh = PushState::load(&path).unwrap();
        assert_eq!(fresh.device_id, identity);
        assert!(fresh.owner.is_none());
        assert!(fresh.pending.is_empty());
        let backup = std::fs::read_dir(directory.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|entry| entry != &path)
            .unwrap();
        assert_eq!(std::fs::read_to_string(backup).unwrap(), bytes);
        assert!(PushState::load(&path).is_ok());
    }

    #[test]
    fn legacy_state_gains_a_saved_secret_without_changing_pending_revocations() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        let mut state = PushState::load(&path).unwrap();
        let mut registration = state
            .registration("abcdef".into(), "org.useorbit.desktop", false)
            .unwrap();
        registration.auth_secret = "apns".into();
        state
            .stage("account-a".into(), registration.clone())
            .unwrap();
        let mut legacy = serde_json::to_value(&state).unwrap();
        legacy.as_object_mut().unwrap().remove("pushSecret");
        std::fs::write(&path, serde_json::to_vec(&legacy).unwrap()).unwrap();

        let migrated = PushState::load(&path).unwrap();

        assert_eq!(migrated.device_id, state.device_id);
        assert_eq!(migrated.pending[0].registration, registration);
        assert_eq!(migrated.push_secret.len(), 43);
        assert_eq!(
            PushState::load(&path).unwrap().push_secret,
            migrated.push_secret
        );
        let saved: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(
            saved["pushSecret"].as_str(),
            Some(migrated.push_secret.as_str())
        );
    }

    #[test]
    fn registrations_reuse_a_saved_install_secret_instead_of_the_transport() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        let state = PushState::load(&path).unwrap();
        let registration = state
            .registration("abcdef".into(), "org.useorbit.desktop", false)
            .unwrap();
        assert_ne!(registration.auth_secret, registration.key_transport);
        assert_eq!(registration.auth_secret.len(), 43);
        let restored = PushState::load(&path).unwrap();
        assert_eq!(
            restored
                .registration(
                    "https://dm3p.notify.windows.com/?token=next".into(),
                    "",
                    true
                )
                .unwrap()
                .auth_secret,
            registration.auth_secret
        );
        let other = PushState::load(&directory.path().join("other.json")).unwrap();
        assert_ne!(
            other
                .registration("abcd".into(), "org.useorbit.desktop", false)
                .unwrap()
                .auth_secret,
            registration.auth_secret
        );
    }

    #[test]
    fn unstaged_commits_preserve_the_owner_and_other_accounts_pending_work() {
        let directory = tempfile::tempdir().unwrap();
        let mut state = PushState::load(&directory.path().join("push.json")).unwrap();
        let registration = state
            .registration("abcdef".into(), "org.useorbit.desktop", false)
            .unwrap();
        state
            .stage("account-a".into(), registration.clone())
            .unwrap();
        let before = serde_json::to_value(&state).unwrap();
        assert_eq!(
            state.commit("account-b".into(), registration.clone()),
            Err("Native registration was not staged")
        );
        assert_eq!(serde_json::to_value(&state).unwrap(), before);
        state
            .stage("account-b".into(), registration.clone())
            .unwrap();
        state
            .commit("account-a".into(), registration.clone())
            .unwrap();
        assert_eq!(state.owner.as_deref(), Some("account-a"));
        assert_eq!(state.registration, Some(registration));
        assert_eq!(state.pending.len(), 1);
        assert_eq!(state.pending[0].owner, "account-b");
    }

    #[test]
    fn saved_language_and_uncertain_revocations_survive_repeated_atomic_writes() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("nested/push.json");
        let mut state = PushState::load(&path).unwrap();
        let identity = state.device_id;
        let registration = state
            .registration("abcdef".into(), "org.useorbit.desktop", false)
            .unwrap();
        state
            .stage("account-a".into(), registration.clone())
            .unwrap();
        state
            .commit("account-a".into(), registration.clone())
            .unwrap();
        state.language = Some("pt-BR".into());
        let mut session = PushSession::default();
        session.restore(Some("account-a".into()), &state);
        session.suspend(&mut state, "account-a").unwrap();
        state.save(&path).unwrap();
        let restored = PushState::load(&path).unwrap();
        assert_eq!(restored.device_id, identity);
        assert_eq!(restored.language.as_deref(), Some("pt-BR"));
        assert!(restored.owner.is_none());
        assert!(restored.registration.is_none());
        assert_eq!(restored.pending.len(), 1);
        assert!(restored.pending[0].revoke);
        assert_eq!(restored.pending[0].owner, "account-a");
        assert_eq!(restored.pending[0].registration, registration);
        assert_eq!(
            std::fs::read_dir(path.parent().unwrap()).unwrap().count(),
            1
        );
    }

    #[test]
    fn unreadable_or_corrupt_settings_fail_without_replacing_the_device_identity() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        let corrupt = b"{invalid registration";
        std::fs::write(&path, corrupt).unwrap();
        assert!(PushState::load(&path).is_ok());
        let backup = std::fs::read_dir(directory.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|entry| entry != &path)
            .unwrap();
        assert_eq!(std::fs::read(backup).unwrap(), corrupt);
        assert!(PushState::load(directory.path()).is_err());
    }

    #[test]
    fn startup_apns_click_opens_once_only_for_the_restored_push_owner() {
        let saved = PushState {
            language: None,
            device_id: Uuid::new_v4(),
            push_secret: "saved-install-secret".into(),
            owner: Some("account-a".into()),
            registration: None,
            pending: Vec::new(),
        };
        let payload = r#"{"body":{"url":"/habits/example"}}"#;
        let mut session = PushSession::default();
        let mut navigations = Vec::new();
        navigations.extend(session.response(&saved, payload, false));
        assert!(navigations.is_empty());
        navigations.extend(session.restore(None, &saved));
        navigations.extend(session.restore(Some("account-a".into()), &saved));
        navigations.extend(session.restore(Some("account-a".into()), &saved));
        assert_eq!(
            navigations,
            vec![crate::push_action::Response::Open(Some(
                "/habits/example".into()
            ))]
        );

        let mut replacement = PushSession::default();
        assert_eq!(replacement.response(&saved, payload, false), None);
        assert_eq!(replacement.restore(Some("account-b".into()), &saved), None);
        assert_eq!(replacement.restore(Some("account-a".into()), &saved), None);
    }

    #[test]
    fn startup_done_waits_for_its_owner_and_keeps_the_action_instead_of_opening() {
        let saved = PushState {
            language: Some("pt-BR".into()),
            device_id: Uuid::new_v4(),
            push_secret: "saved-install-secret".into(),
            owner: Some("account-a".into()),
            registration: None,
            pending: Vec::new(),
        };
        let payload = r#"{"body":{"habitId":"11111111-1111-4111-8111-111111111111","doneToken":"one-use-token","url":"/"}}"#;
        let mut session = PushSession::default();
        assert_eq!(session.response(&saved, payload, true), None);
        assert_eq!(session.restore(None, &saved), None);
        assert!(matches!(
            session.restore(Some("account-a".into()), &saved),
            Some(crate::push_action::Response::Done(_))
        ));
        assert_eq!(session.restore(Some("account-a".into()), &saved), None);
        let mut replacement = PushSession::default();
        assert_eq!(replacement.response(&saved, payload, true), None);
        assert_eq!(replacement.restore(Some("account-b".into()), &saved), None);
        assert_eq!(replacement.restore(Some("account-a".into()), &saved), None);
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        saved.save(&path).unwrap();
        assert_eq!(
            PushState::load(&path).unwrap().language.as_deref(),
            Some("pt-BR")
        );
    }

    #[test]
    fn windows_toast_arguments_survive_restart_and_only_restore_their_owner() {
        let directory = tempfile::tempdir().unwrap();
        let mut saved = PushState::load(&directory.path().join("push.json")).unwrap();
        saved.owner = Some("account-a".into());
        let notice = crate::push_action::WindowsNotice {
            owner: "account-a".into(),
            reminder: crate::push_action::Reminder {
                habit_id: Some("11111111-1111-4111-8111-111111111111".parse().unwrap()),
                done_token: Some("one-use-token".into()),
                ..Default::default()
            },
        };
        let payload = serde_json::to_string(&notice).unwrap();
        let mut session = PushSession::default();
        assert_eq!(session.windows_response(&saved, &payload, true), None);
        assert_eq!(session.restore(Some("account-b".into()), &saved), None);
        assert_eq!(session.restore(Some("account-a".into()), &saved), None);
        let mut session = PushSession::default();
        saved.owner = Some("account-b".into());
        assert_eq!(session.windows_response(&saved, &payload, true), None);
        assert_eq!(session.restore(Some("account-b".into()), &saved), None);
        assert_eq!(session.windows_response(&saved, "invalid", true), None);
    }

    #[test]
    fn failed_revoke_pauses_delivery_and_keeps_the_endpoint_for_retry_after_restart() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("push.json");
        let mut saved = PushState::load(&path).unwrap();
        let registration = saved
            .registration("abcd".into(), "org.useorbit.desktop", false)
            .unwrap();
        saved
            .stage("account-a".into(), registration.clone())
            .unwrap();
        saved
            .commit("account-a".into(), registration.clone())
            .unwrap();
        let mut session = PushSession::default();
        session.restore(Some("account-a".into()), &saved);
        session.suspend(&mut saved, "account-a").unwrap();
        assert!(!session.owns(&saved));
        saved.save(&path).unwrap();
        let saved = PushState::load(&path).unwrap();
        let mut restarted = PushSession::default();
        restarted.restore(Some("account-a".into()), &saved);
        assert!(!restarted.owns(&saved));
        assert_eq!(saved.owner, None);
        assert_eq!(saved.registration, None);
        assert_eq!(saved.pending.len(), 1);
        assert_eq!(saved.pending[0].owner, "account-a");
        assert_eq!(saved.pending[0].registration, registration);
        assert!(saved.pending[0].revoke);
    }

    #[test]
    fn a_stale_failed_revoke_keeps_the_replacement_account_active() {
        let directory = tempfile::tempdir().unwrap();
        let mut saved = PushState::load(&directory.path().join("push.json")).unwrap();
        let registration = saved
            .registration("abcd".into(), "org.useorbit.desktop", false)
            .unwrap();
        saved
            .stage("account-a".into(), registration.clone())
            .unwrap();
        saved
            .stage("account-b".into(), registration.clone())
            .unwrap();
        saved
            .commit("account-b".into(), registration.clone())
            .unwrap();
        let mut session = PushSession::default();
        session.restore(Some("account-b".into()), &saved);
        session.suspend(&mut saved, "account-a").unwrap();
        assert!(session.owns(&saved));
        assert_eq!(saved.owner.as_deref(), Some("account-b"));
        assert_eq!(saved.registration, Some(registration));
        assert_eq!(saved.pending.len(), 1);
        assert!(saved.pending[0].revoke);
    }

    #[test]
    fn native_payloads_preserve_the_producers_localized_content_and_nested_apns_destination() {
        for (title, body) in [
            ("Time to read", "Keep your habit going"),
            ("Hora de ler", "Continue seu hábito 📚"),
        ] {
            let url = "/chat?proactiveId=example";
            let raw = serde_json::json!({ "title": title, "body": body, "url": url });
            let notice: RawNotice = serde_json::from_value(raw).unwrap();
            assert_eq!(
                notice,
                RawNotice {
                    title: title.into(),
                    body: Some(body.into()),
                    reminder: crate::push_action::Reminder {
                        url: Some(url.into()),
                        ..Default::default()
                    }
                }
            );
            let apns = serde_json::json!({ "aps": { "alert": { "title": title, "body": body }, "sound": "default" }, "body": { "url": url } });
            assert_eq!(
                crate::push_action::apns_response(&apns.to_string(), false),
                Some(crate::push_action::Response::Open(Some(url.to_owned())))
            );
        }
        assert_eq!(
            crate::push_action::apns_response(
                r#"{"aps":{"alert":{"title":"Orbit","body":"Reminder"}},"body":{"url":null}}"#,
                false
            ),
            Some(crate::push_action::Response::Open(None))
        );
        assert!(serde_json::from_str::<RawNotice>(r#"{"title":123}"#).is_err());
        assert_eq!(crate::push_action::apns_response("invalid", false), None);
        let repeat = r#"{"body":{"url":"/","habitId":"11111111-1111-4111-8111-111111111111","doneToken":"one-use-token"}}"#;
        assert_eq!(
            crate::push_action::apns_response(repeat, false),
            Some(crate::push_action::Response::Open(Some(
                "/habits/11111111-1111-4111-8111-111111111111".into()
            )))
        );
    }

    #[test]
    fn renewal_and_restart_preserve_the_device_identity() {
        let directory = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let path = directory.join("push.json");
        let mut state = PushState::load(&path).unwrap();
        let first = state
            .registration(
                "https://dm3p.notify.windows.com/?token=first".into(),
                "",
                true,
            )
            .unwrap();
        state.stage("account-a".into(), first.clone()).unwrap();
        state.stage("account-a".into(), first.clone()).unwrap();
        state.save(&path).unwrap();
        state = PushState::load(&path).unwrap();
        assert_eq!(state.pending.len(), 1);
        assert_eq!(state.pending[0].registration, first);
        state.commit("account-a".into(), first.clone()).unwrap();
        assert!(state.pending.is_empty());
        state.owner = Some("account-a".into());
        state.registration = Some(first.clone());
        state.save(&path).unwrap();
        let restarted = PushState::load(&path).unwrap();
        let renewed = restarted
            .registration(
                "https://dm3p.notify.windows.com/?token=renewed".into(),
                "",
                true,
            )
            .unwrap();
        assert_eq!(first.device_id, renewed.device_id);
        assert_ne!(first.endpoint, renewed.endpoint);
        assert_eq!(restarted.owner.as_deref(), Some("account-a"));
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn native_registrations_accept_only_the_transport_contract() {
        let state = PushState {
            language: None,
            device_id: Uuid::new_v4(),
            push_secret: "saved-install-secret".into(),
            owner: None,
            registration: None,
            pending: Vec::new(),
        };
        for endpoint in [
            "http://notify.windows.com/",
            "https://notify.windows.com.evil.org/",
            "https://user@notify.windows.com/",
            "https://notify.windows.com:444/",
            "https://notify.windows.com/#fragment",
        ] {
            assert!(state.registration(endpoint.into(), "", true).is_err());
        }
        for topic in ["org.useorbit.desktop", "org.useorbit.desktop.staging"] {
            let registration = state.registration("ab1234ef".into(), topic, false).unwrap();
            assert_eq!(registration.apns_topic.as_deref(), Some(topic));
            assert_eq!(registration.key_transport, "apns");
        }
        assert!(state
            .registration("not-a-token".into(), "org.useorbit.desktop", false)
            .is_err());
        assert!(state
            .registration("abcdef".into(), "another.topic", false)
            .is_err());
    }

    #[test]
    fn clicks_use_the_web_worker_launch_contract_without_opening_external_origins() {
        for url in [
            "/chat?proactiveId=example",
            "/progress?wrapped=month&year=2026&month=9",
            "/habits/example",
            "https://untrusted.example/?x=1#fragment",
        ] {
            let path = launch_path(Some(url));
            let destination = tauri::Url::parse("https://app-staging.useorbit.org/")
                .unwrap()
                .join(&path)
                .unwrap();
            assert_eq!(destination.host_str(), Some("app-staging.useorbit.org"));
            assert_eq!(destination.path(), "/");
            assert_eq!(
                destination.query_pairs().collect::<Vec<_>>(),
                vec![("notificationUrl".into(), url.into())]
            );
        }
        assert_eq!(launch_path(None), "/");
    }
}
