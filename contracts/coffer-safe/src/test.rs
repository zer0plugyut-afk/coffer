#![cfg(test)]
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{testutils::BytesN as _, vec, Env, IntoVal};

fn key(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}
fn pk(e: &Env, k: &SigningKey) -> BytesN<32> {
    BytesN::from_array(e, &k.verifying_key().to_bytes())
}
fn sign(e: &Env, k: &SigningKey, payload: &BytesN<32>) -> Signature {
    Signature { public_key: pk(e, k), signature: BytesN::from_array(e, &k.sign(&payload.to_array()).to_bytes()) }
}
fn sorted(mut v: std::vec::Vec<Signature>) -> std::vec::Vec<Signature> {
    v.sort_by(|a, b| a.public_key.to_array().cmp(&b.public_key.to_array()));
    v
}

#[test]
fn two_of_three() {
    let e = Env::default();
    let (a, b, c) = (key(1), key(2), key(3));
    let owners = vec![&e, pk(&e, &a), pk(&e, &b), pk(&e, &c)];
    let id = e.register(CofferSafe, (String::from_str(&e, "Team"), owners.clone(), 2u32));
    let client = CofferSafeClient::new(&e, &id);
    assert_eq!(client.threshold(), 2);
    assert_eq!(client.owners().len(), 3);

    let payload = BytesN::<32>::random(&e);
    let check = |sigs: std::vec::Vec<Signature>| {
        let mut v = Vec::new(&e);
        for s in sigs {
            v.push_back(s);
        }
        e.try_invoke_contract_check_auth::<SafeError>(&id, &payload, v.into_val(&e), &Vec::new(&e))
    };
    assert!(check(sorted(std::vec![sign(&e, &a, &payload), sign(&e, &c, &payload)])).is_ok());
    assert_eq!(check(std::vec![sign(&e, &a, &payload)]).err().unwrap().unwrap(), SafeError::NotEnoughSignatures);
    let s = sign(&e, &b, &payload);
    assert_eq!(check(std::vec![s.clone(), s]).err().unwrap().unwrap(), SafeError::SignaturesNotSorted);
    let outsider = key(9);
    assert_eq!(check(sorted(std::vec![sign(&e, &a, &payload), sign(&e, &outsider, &payload)])).err().unwrap().unwrap(), SafeError::UnknownSigner);
}

#[test]
#[should_panic]
fn rejects_duplicate_owner() {
    let e = Env::default();
    let a = key(1);
    let owners = vec![&e, pk(&e, &a), pk(&e, &a)];
    e.register(CofferSafe, (String::from_str(&e, "x"), owners, 1u32));
}

#[test]
#[should_panic]
fn rejects_threshold_above_owners() {
    let e = Env::default();
    let owners = vec![&e, pk(&e, &key(1)), pk(&e, &key(2))];
    e.register(CofferSafe, (String::from_str(&e, "x"), owners, 3u32));
}
