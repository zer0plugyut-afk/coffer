//! Coffer Safe: an M-of-N multisig smart account for Stellar.
//!
//! Owners are ed25519 public keys. A call that needs the Safe's authorization
//! passes when at least `threshold` distinct owners signed the Soroban
//! authorization payload. Signatures must be sorted by public key (strictly
//! increasing), which rules out counting one owner twice.
//!
//! Changing owners or the threshold is itself a call on the Safe, so it needs
//! the same M-of-N approval.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    BytesN, Env, String, Vec,
};

const MAX_OWNERS: u32 = 10;
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owners,
    Threshold,
    Name,
}

#[contracttype]
#[derive(Clone)]
pub struct Signature {
    pub public_key: BytesN<32>,
    pub signature: BytesN<64>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum SafeError {
    NoOwners = 1,
    TooManyOwners = 2,
    BadThreshold = 3,
    DuplicateOwner = 4,
    NotEnoughSignatures = 5,
    UnknownSigner = 6,
    SignaturesNotSorted = 7,
}

#[contractevent(topics = ["safe_configured"])]
pub struct SafeConfigured {
    pub owners: Vec<BytesN<32>>,
    pub threshold: u32,
}

#[contract]
pub struct CofferSafe;

fn validate(owners: &Vec<BytesN<32>>, threshold: u32) -> Result<(), SafeError> {
    let n = owners.len();
    if n == 0 {
        return Err(SafeError::NoOwners);
    }
    if n > MAX_OWNERS {
        return Err(SafeError::TooManyOwners);
    }
    if threshold == 0 || threshold > n {
        return Err(SafeError::BadThreshold);
    }
    for i in 0..n {
        for j in (i + 1)..n {
            if owners.get_unchecked(i) == owners.get_unchecked(j) {
                return Err(SafeError::DuplicateOwner);
            }
        }
    }
    Ok(())
}

fn store(e: &Env, owners: &Vec<BytesN<32>>, threshold: u32) {
    e.storage().instance().set(&DataKey::Owners, owners);
    e.storage().instance().set(&DataKey::Threshold, &threshold);
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    SafeConfigured { owners: owners.clone(), threshold }.publish(e);
}

#[contractimpl]
impl CofferSafe {
    pub fn __constructor(e: Env, name: String, owners: Vec<BytesN<32>>, threshold: u32) -> Result<(), SafeError> {
        validate(&owners, threshold)?;
        e.storage().instance().set(&DataKey::Name, &name);
        store(&e, &owners, threshold);
        Ok(())
    }

    pub fn name(e: Env) -> String {
        e.storage().instance().get(&DataKey::Name).unwrap_or(String::from_str(&e, ""))
    }

    pub fn owners(e: Env) -> Vec<BytesN<32>> {
        e.storage().instance().get(&DataKey::Owners).unwrap_or(Vec::new(&e))
    }

    pub fn threshold(e: Env) -> u32 {
        e.storage().instance().get(&DataKey::Threshold).unwrap_or(0)
    }

    /// Replace the owners and threshold. Needs the Safe's own M-of-N approval.
    pub fn update_owners(e: Env, owners: Vec<BytesN<32>>, threshold: u32) -> Result<(), SafeError> {
        e.current_contract_address().require_auth();
        validate(&owners, threshold)?;
        store(&e, &owners, threshold);
        Ok(())
    }
}

#[contractimpl]
impl CustomAccountInterface for CofferSafe {
    type Signature = Vec<Signature>;
    type Error = SafeError;

    #[allow(non_snake_case)]
    fn __check_auth(e: Env, signature_payload: Hash<32>, signatures: Vec<Signature>, _auth_contexts: Vec<Context>) -> Result<(), SafeError> {
        let owners: Vec<BytesN<32>> = e.storage().instance().get(&DataKey::Owners).unwrap_or(Vec::new(&e));
        let threshold: u32 = e.storage().instance().get(&DataKey::Threshold).unwrap_or(u32::MAX);
        if signatures.len() < threshold {
            return Err(SafeError::NotEnoughSignatures);
        }
        let payload = signature_payload.to_bytes();
        let mut prev: Option<BytesN<32>> = None;
        for sig in signatures.iter() {
            if let Some(p) = &prev {
                if *p >= sig.public_key {
                    return Err(SafeError::SignaturesNotSorted);
                }
            }
            if !owners.contains(&sig.public_key) {
                return Err(SafeError::UnknownSigner);
            }
            e.crypto().ed25519_verify(&sig.public_key, &payload.clone().into(), &sig.signature);
            prev = Some(sig.public_key.clone());
        }
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }
}

#[cfg(test)]
mod test;
