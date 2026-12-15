#![no_std]
//! A simple SEP-41 test token for Stellar Testnet. Coffer's operator is the admin and the only account that can mint,
//! so the Coffer faucet can hand out public test USDC, EURC, WBTC and USDT with one click. No trustlines are needed.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, MuxedAddress, String,
};

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Name,
    Symbol,
    Decimals,
    Bal(Address),
    Allow(Address, Address),
}

#[contracttype]
#[derive(Clone)]
pub struct Allowance {
    pub amount: i128,
    pub expiration_ledger: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    ExpirationInPast = 4,
}

const DAY: u32 = 17280;
const BUMP: u32 = 60 * DAY;
const THRESHOLD: u32 = 30 * DAY;

fn bump_instance(e: &Env) {
    e.storage().instance().extend_ttl(THRESHOLD, BUMP);
}

fn balance_of(e: &Env, id: &Address) -> i128 {
    e.storage().persistent().get(&Key::Bal(id.clone())).unwrap_or(0)
}

fn write_balance(e: &Env, id: &Address, amount: i128) {
    let k = Key::Bal(id.clone());
    e.storage().persistent().set(&k, &amount);
    e.storage().persistent().extend_ttl(&k, THRESHOLD, BUMP);
}

fn allowance_of(e: &Env, from: &Address, spender: &Address) -> Allowance {
    let k = Key::Allow(from.clone(), spender.clone());
    match e.storage().temporary().get::<_, Allowance>(&k) {
        Some(a) if a.expiration_ledger >= e.ledger().sequence() => a,
        _ => Allowance { amount: 0, expiration_ledger: 0 },
    }
}

fn move_balance(e: &Env, from: &Address, to: &Address, amount: i128) -> Result<(), Error> {
    if amount < 0 {
        return Err(Error::NegativeAmount);
    }
    let from_bal = balance_of(e, from);
    if from_bal < amount {
        return Err(Error::InsufficientBalance);
    }
    if from != to {
        write_balance(e, from, from_bal - amount);
        write_balance(e, to, balance_of(e, to) + amount);
    }
    Ok(())
}

fn spend_allowance(e: &Env, from: &Address, spender: &Address, amount: i128) -> Result<(), Error> {
    let a = allowance_of(e, from, spender);
    if a.amount < amount {
        return Err(Error::InsufficientAllowance);
    }
    let k = Key::Allow(from.clone(), spender.clone());
    e.storage().temporary().set(&k, &Allowance { amount: a.amount - amount, expiration_ledger: a.expiration_ledger });
    Ok(())
}

#[contract]
pub struct TestToken;

#[contractimpl]
impl TestToken {
    pub fn __constructor(e: Env, admin: Address, name: String, symbol: String, decimals: u32) {
        e.storage().instance().set(&Key::Admin, &admin);
        e.storage().instance().set(&Key::Name, &name);
        e.storage().instance().set(&Key::Symbol, &symbol);
        e.storage().instance().set(&Key::Decimals, &decimals);
    }

    pub fn admin(e: Env) -> Address {
        e.storage().instance().get(&Key::Admin).unwrap()
    }

    /// Mint test tokens to `to`. Only the admin (Coffer's operator) can mint.
    pub fn mint(e: Env, to: Address, amount: i128) -> Result<(), Error> {
        if amount < 0 {
            return Err(Error::NegativeAmount);
        }
        let admin: Address = e.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        bump_instance(&e);
        write_balance(&e, &to, balance_of(&e, &to) + amount);
        e.events().publish((symbol_short!("mint"), to), amount);
        Ok(())
    }

    pub fn allowance(e: Env, from: Address, spender: Address) -> i128 {
        allowance_of(&e, &from, &spender).amount
    }

    pub fn approve(e: Env, from: Address, spender: Address, amount: i128, expiration_ledger: u32) -> Result<(), Error> {
        from.require_auth();
        if amount < 0 {
            return Err(Error::NegativeAmount);
        }
        if amount > 0 && expiration_ledger < e.ledger().sequence() {
            return Err(Error::ExpirationInPast);
        }
        bump_instance(&e);
        let k = Key::Allow(from, spender.clone());
        e.storage().temporary().set(&k, &Allowance { amount, expiration_ledger });
        let live = expiration_ledger.saturating_sub(e.ledger().sequence());
        e.storage().temporary().extend_ttl(&k, live, live);
        e.events().publish((symbol_short!("approve"), spender), amount);
        Ok(())
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        bump_instance(&e);
        balance_of(&e, &id)
    }

    pub fn transfer(e: Env, from: Address, to: MuxedAddress, amount: i128) -> Result<(), Error> {
        from.require_auth();
        bump_instance(&e);
        let to = to.address();
        move_balance(&e, &from, &to, amount)?;
        e.events().publish((symbol_short!("transfer"), from, to), amount);
        Ok(())
    }

    pub fn transfer_from(e: Env, spender: Address, from: Address, to: Address, amount: i128) -> Result<(), Error> {
        spender.require_auth();
        bump_instance(&e);
        spend_allowance(&e, &from, &spender, amount)?;
        move_balance(&e, &from, &to, amount)?;
        e.events().publish((symbol_short!("transfer"), from, to), amount);
        Ok(())
    }

    pub fn burn(e: Env, from: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        bump_instance(&e);
        if amount < 0 {
            return Err(Error::NegativeAmount);
        }
        let bal = balance_of(&e, &from);
        if bal < amount {
            return Err(Error::InsufficientBalance);
        }
        write_balance(&e, &from, bal - amount);
        e.events().publish((symbol_short!("burn"), from), amount);
        Ok(())
    }

    pub fn burn_from(e: Env, spender: Address, from: Address, amount: i128) -> Result<(), Error> {
        spender.require_auth();
        bump_instance(&e);
        spend_allowance(&e, &from, &spender, amount)?;
        let bal = balance_of(&e, &from);
        if bal < amount {
            return Err(Error::InsufficientBalance);
        }
        write_balance(&e, &from, bal - amount);
        e.events().publish((symbol_short!("burn"), from), amount);
        Ok(())
    }

    pub fn decimals(e: Env) -> u32 {
        e.storage().instance().get(&Key::Decimals).unwrap()
    }

    pub fn name(e: Env) -> String {
        e.storage().instance().get(&Key::Name).unwrap()
    }

    pub fn symbol(e: Env) -> String {
        e.storage().instance().get(&Key::Symbol).unwrap()
    }
}
