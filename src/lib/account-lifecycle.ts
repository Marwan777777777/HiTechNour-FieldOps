export type AccountState = "pending" | "active" | "suspended" | "archived" | "rejected" | "review";

export const transitions = {
  pending: { approve: "active", reject: "rejected" },
  active: { suspend: "suspended", archive: "archived" },
  suspended: { reinstate: "active", archive: "archived" },
  archived: { restore: "review" },
  rejected: {},
  review: { reinstate: "active", archive: "archived" },
} as const satisfies Record<AccountState, Record<string, AccountState>>;

export type AccountAction = "approve" | "reject" | "suspend" | "reinstate" | "archive" | "restore";

// Only known codes enter audit history. No free-form credentials or personnel notes.
export const decisionReasons = {
  suspend: ["access_review", "temporary_absence", "security_concern"],
  archive: ["employment_ended", "duplicate_record", "administrative_review"],
  reject: ["registration_unverified", "duplicate_record", "registration_declined"],
} as const;

export type DecisionReason = (typeof decisionReasons)[keyof typeof decisionReasons][number];

export type AccountChange = {
  userId: string;
  action: AccountAction;
  expectedState: AccountState;
  expectedVersion: number;
  reason?: DecisionReason;
};


export const accountReasons: Record<AccountAction, string> = {
  approve: "registration_approved",
  reject: "registration_declined",
  suspend: "access_review",
  reinstate: "access_authorized",
  archive: "employment_record_archived",
  restore: "employment_review_requested",
};
