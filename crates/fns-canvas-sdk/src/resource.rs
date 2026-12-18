//! Host policy for future sandboxed instances. This module starts no runtime,
//! opens no resources, and imposes no limits on trusted native modules.

use serde::{Deserialize, Serialize};
use std::fmt;

const MIB: u64 = 1_048_576;

/// Per invocation fuel and elapsed-time budgets, per instance memory cap,
/// and per-plugin combined persistent state and asset storage budget.
/// The runtime must enforce both execution limits and account for host calls.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ResourceLimits {
    pub fuel_limit: u64,
    pub execution_timeout_ms: u64,
    pub max_memory_bytes: u64,
    pub max_storage_bytes: u64,
}

impl Default for ResourceLimits {
    fn default() -> Self {
        Self {
            fuel_limit: 2_000_000,
            execution_timeout_ms: 20,
            max_memory_bytes: 64 * MIB,
            max_storage_bytes: 32 * MIB,
        }
    }
}

/// A host-owned user preference, never deserialized from a plugin manifest.
/// Unset fields inherit the host defaults; zero storage disables writes.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ResourceLimitOverrides {
    pub fuel_limit: Option<u64>,
    pub execution_timeout_ms: Option<u64>,
    pub max_memory_bytes: Option<u64>,
    pub max_storage_bytes: Option<u64>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct InvalidResourceLimit(pub &'static str);

impl fmt::Display for InvalidResourceLimit {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} is outside the permitted sandbox range", self.0)
    }
}
impl std::error::Error for InvalidResourceLimit {}

impl ResourceLimits {
    /// An implementation may lower these bounds but cannot bypass them
    /// via user settings. Runtime-wide quotas are enforced separately.
    pub const HARD_MAX: Self = Self {
        fuel_limit: 50_000_000,
        execution_timeout_ms: 100,
        max_memory_bytes: 256 * MIB,
        max_storage_bytes: 256 * MIB,
    };

    fn validate_within(self, ceiling: Self) -> Result<Self, InvalidResourceLimit> {
        for (name, value, min, max) in [
            ("fuel_limit", self.fuel_limit, 1, ceiling.fuel_limit),
            (
                "execution_timeout_ms",
                self.execution_timeout_ms,
                1,
                ceiling.execution_timeout_ms,
            ),
            (
                "max_memory_bytes",
                self.max_memory_bytes,
                65_536,
                ceiling.max_memory_bytes,
            ),
            (
                "max_storage_bytes",
                self.max_storage_bytes,
                0,
                ceiling.max_storage_bytes,
            ),
        ] {
            if value < min || value > max {
                return Err(InvalidResourceLimit(name));
            }
        }
        Ok(self)
    }

    /// Rejects invalid values rather than treating zero as unlimited, or
    /// silently raising/lowering choices made by the user or administrator.
    pub fn with_user_overrides(
        self,
        overrides: ResourceLimitOverrides,
        host_ceiling: Self,
    ) -> Result<Self, InvalidResourceLimit> {
        host_ceiling.validate_within(Self::HARD_MAX)?;
        Self {
            fuel_limit: overrides.fuel_limit.unwrap_or(self.fuel_limit),
            execution_timeout_ms: overrides
                .execution_timeout_ms
                .unwrap_or(self.execution_timeout_ms),
            max_memory_bytes: overrides.max_memory_bytes.unwrap_or(self.max_memory_bytes),
            max_storage_bytes: overrides
                .max_storage_bytes
                .unwrap_or(self.max_storage_bytes),
        }
        .validate_within(host_ceiling)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SandboxVisibility {
    Visible,
    Minimized,
    OutsideViewport,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BudgetViolation {
    FuelExhausted,
    DeadlineExceeded,
    MemoryLimitExceeded,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum SandboxState {
    #[default]
    Ready,
    Sleeping,
    Suspended(BudgetViolation),
}

impl SandboxState {
    /// Accepts an effective grant from the host, never a package declaration.
    #[must_use]
    pub fn for_visibility(
        self,
        visibility: SandboxVisibility,
        background_tick_granted: bool,
    ) -> Self {
        match self {
            Self::Suspended(_) => self,
            _ if visibility == SandboxVisibility::Visible || background_tick_granted => Self::Ready,
            _ => Self::Sleeping,
        }
    }

    #[must_use]
    pub fn allows_update(self) -> bool {
        matches!(self, Self::Ready)
    }

    /// Returns true only on the first suspension so the host can notify once.
    /// Resuming requires an explicit user action and a host-created fresh state.
    pub fn suspend(&mut self, reason: BudgetViolation) -> bool {
        if matches!(self, Self::Suspended(_)) {
            return false;
        }
        *self = Self::Suspended(reason);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_and_host_overrides_are_bounded() {
        let defaults = ResourceLimits::default();
        assert_eq!(defaults.max_memory_bytes, 64 * MIB);
        let policy = defaults
            .with_user_overrides(
                ResourceLimitOverrides {
                    max_memory_bytes: Some(48 * MIB),
                    max_storage_bytes: Some(0),
                    ..Default::default()
                },
                ResourceLimits::HARD_MAX,
            )
            .unwrap();
        assert_eq!(policy.max_memory_bytes, 48 * MIB);
        assert_eq!(policy.max_storage_bytes, 0);
        assert_eq!(policy.fuel_limit, defaults.fuel_limit);
    }

    #[test]
    fn invalid_or_unlimited_preferences_are_rejected() {
        let defaults = ResourceLimits::default();
        for (settings, field) in [
            (r#"{"fuel_limit":0}"#, "fuel_limit"),
            (r#"{"execution_timeout_ms":101}"#, "execution_timeout_ms"),
            (r#"{"max_memory_bytes":65535}"#, "max_memory_bytes"),
            (
                r#"{"max_storage_bytes":18446744073709551615}"#,
                "max_storage_bytes",
            ),
        ] {
            let custom: ResourceLimitOverrides = serde_json::from_str(settings).unwrap();
            assert_eq!(
                defaults.with_user_overrides(custom, ResourceLimits::HARD_MAX),
                Err(InvalidResourceLimit(field))
            );
        }
        let lower_ceiling = ResourceLimits {
            max_memory_bytes: 32 * MIB,
            ..ResourceLimits::HARD_MAX
        };
        assert_eq!(
            defaults.with_user_overrides(Default::default(), lower_ceiling),
            Err(InvalidResourceLimit("max_memory_bytes"))
        );
        assert!(serde_json::from_str::<ResourceLimitOverrides>(r#"{"disabled":true}"#).is_err());
    }

    #[test]
    fn visibility_does_not_resume_a_suspended_instance() {
        let mut state = SandboxState::Ready;
        for visibility in [
            SandboxVisibility::Minimized,
            SandboxVisibility::OutsideViewport,
        ] {
            assert_eq!(
                state.for_visibility(visibility, false),
                SandboxState::Sleeping
            );
            assert!(state.for_visibility(visibility, true).allows_update());
        }
        assert!(state.suspend(BudgetViolation::FuelExhausted));
        assert!(!state.suspend(BudgetViolation::DeadlineExceeded));
        assert_eq!(
            state.for_visibility(SandboxVisibility::Visible, true),
            SandboxState::Suspended(BudgetViolation::FuelExhausted)
        );
        assert!(!state.allows_update());
    }
}
