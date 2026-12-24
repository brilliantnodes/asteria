//! Tests with a device made of software: it holds a key and signs the way a phone does.
extern crate std;

use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use soroban_sdk::{testutils::EnvTestConfig, vec, Bytes, BytesN, Env, IntoVal, InvokeError, Vec};

use super::*;

/// The owner is there, and was recognised.
const RECOGNISED: u8 = 0x05;
const ONLY_THERE: u8 = 0x01;

struct Device(SigningKey);

impl Device {
    fn new(seed: u8) -> Device {
        Device(SigningKey::from_slice(&[seed; 32]).unwrap())
    }

    fn key(&self, e: &Env) -> BytesN<65> {
        let point = self.0.verifying_key().to_encoded_point(false);
        BytesN::from_array(e, point.as_bytes().try_into().unwrap())
    }

    fn sign(&self, e: &Env, challenge: &[u8; 32], flags: u8, kind: &str) -> Approval {
        let client_data = std::format!(
            r#"{{"type":"{kind}","challenge":"{}","origin":"https://fund.example"}}"#,
            base64_url(challenge)
        );
        let mut about = [7u8; 37];
        about[32] = flags;
        let hash = e
            .crypto()
            .sha256(&Bytes::from_slice(e, client_data.as_bytes()));
        let message = [about.as_slice(), &hash.to_array()].concat();
        let signature: Signature = self.0.sign(&message);
        let signature = signature.normalize_s().unwrap_or(signature);
        Approval {
            key: self.key(e),
            signed: WebAuthnSigData {
                signature: BytesN::from_array(e, &signature.to_bytes().into()),
                authenticator_data: Bytes::from_slice(e, &about),
                client_data: Bytes::from_slice(e, client_data.as_bytes()),
            },
        }
    }
}

fn base64_url(bytes: &[u8]) -> std::string::String {
    const SIGNS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let bits: std::string::String = bytes.iter().map(|b| std::format!("{b:08b}")).collect();
    let sixes = bits.as_bytes().chunks(6).map(|six| {
        let six = std::format!("{:0<6}", std::str::from_utf8(six).unwrap());
        SIGNS[usize::from_str_radix(&six, 2).unwrap()] as char
    });
    sixes.collect()
}

struct Owner {
    e: Env,
    account: PasskeyAccountClient<'static>,
    phone: Device,
}

const CALL: [u8; 32] = [42; 32];

fn owner() -> Owner {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let phone = Device::new(1);
    let account = e.register(PasskeyAccount, (phone.key(&e),));
    let account = PasskeyAccountClient::new(&e, &account);
    Owner { e, account, phone }
}

impl Owner {
    /// What this device hands over to join the account.
    fn joining(&self, device: &Device) -> Approval {
        let invitation = self.account.invitation().to_array();
        device.sign(&self.e, &invitation, RECOGNISED, "webauthn.get")
    }

    /// Whether the account lets a call through with this approval.
    fn opens(&self, approval: &Approval) -> Result<(), Result<Error, InvokeError>> {
        let payload = BytesN::from_array(&self.e, &CALL);
        let approval = approval.clone().into_val(&self.e);
        let calls: Vec<Context> = vec![&self.e];
        self.e.try_invoke_contract_check_auth::<Error>(
            &self.account.address,
            &payload,
            approval,
            &calls,
        )
    }
}

#[test]
fn the_owner_opens_the_account() {
    let o = owner();
    let approval = o.phone.sign(&o.e, &CALL, RECOGNISED, "webauthn.get");
    assert_eq!(o.opens(&approval), Ok(()));
}

#[test]
fn another_device_does_not() {
    let o = owner();
    let mut approval = Device::new(2).sign(&o.e, &CALL, RECOGNISED, "webauthn.get");
    assert_eq!(o.opens(&approval), Err(Ok(Error::UnknownKey)));
    approval.key = o.phone.key(&o.e); // it lies about who it is
    assert!(o.opens(&approval).is_err());
}

#[test]
fn an_approval_is_for_one_call_only() {
    let o = owner();
    let other = o.phone.sign(&o.e, &[43; 32], RECOGNISED, "webauthn.get");
    assert!(o.opens(&other).is_err());
}

#[test]
fn the_device_must_have_recognised_its_owner() {
    let o = owner();
    let touched = o.phone.sign(&o.e, &CALL, ONLY_THERE, "webauthn.get");
    assert!(o.opens(&touched).is_err());
    let registered = o.phone.sign(&o.e, &CALL, RECOGNISED, "webauthn.create");
    assert!(o.opens(&registered).is_err());
}

#[test]
fn a_second_device_can_be_added_and_the_first_removed() {
    let o = owner();
    let laptop = Device::new(2);
    let (first, second) = (o.phone.key(&o.e), laptop.key(&o.e));
    let joining = o.joining(&laptop);
    assert!(
        o.account.try_add_passkey(&joining).is_err(),
        "nobody signed"
    );
    o.e.mock_all_auths();
    assert_eq!(
        o.account.try_remove_passkey(&first),
        Err(Ok(Error::WrongNumberOfKeys))
    );
    o.account.add_passkey(&joining);
    assert_eq!(o.e.auths()[0].0, o.account.address);
    assert_eq!(
        o.account.try_add_passkey(&o.joining(&laptop)),
        Err(Ok(Error::KnownKey))
    );
    o.account.remove_passkey(&first);
    assert_eq!(o.account.passkeys(), vec![&o.e, second]);
    let old = o.phone.sign(&o.e, &CALL, RECOGNISED, "webauthn.get");
    assert_eq!(o.opens(&old), Err(Ok(Error::UnknownKey)));
    let new = laptop.sign(&o.e, &CALL, RECOGNISED, "webauthn.get");
    assert_eq!(o.opens(&new), Ok(()));
}

#[test]
fn an_account_has_at_most_five_passkeys() {
    let o = owner();
    o.e.mock_all_auths();
    for seed in 2..=5 {
        o.account.add_passkey(&o.joining(&Device::new(seed)));
    }
    let sixth = o.joining(&Device::new(6));
    assert_eq!(
        o.account.try_add_passkey(&sixth),
        Err(Ok(Error::WrongNumberOfKeys))
    );
}

/// Its first answer is on the ledger for all to see, and does not show that it still works.
#[test]
fn a_lost_device_does_not_join_again_with_its_old_answer() {
    let o = owner();
    o.e.mock_all_auths();
    let laptop = Device::new(2);
    let joining = o.joining(&laptop);
    o.account.add_passkey(&joining);
    o.account.remove_passkey(&laptop.key(&o.e));
    assert!(o.account.try_add_passkey(&joining).is_err());
    o.account.add_passkey(&o.joining(&laptop));
}

/// Otherwise a wrong key could be added, and the last one that works removed.
#[test]
fn a_new_device_must_show_that_it_can_sign() {
    let o = owner();
    o.e.mock_all_auths();
    let laptop = Device::new(2);
    let mut joining = o.joining(&laptop);
    joining.key = BytesN::from_array(&o.e, &[0; 65]);
    assert!(o.account.try_add_passkey(&joining).is_err(), "no such key");
    joining.key = Device::new(3).key(&o.e);
    assert!(o.account.try_add_passkey(&joining).is_err(), "another key");
    let elsewhere = laptop.sign(&o.e, &CALL, RECOGNISED, "webauthn.get");
    assert!(
        o.account.try_add_passkey(&elsewhere).is_err(),
        "not for this"
    );
    assert_eq!(o.account.passkeys().len(), 1);
}
