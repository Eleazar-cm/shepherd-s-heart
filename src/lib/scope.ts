export type ScopeContext =
  | { kind: "none" }
  | { kind: "family"; family: "SHALOM" | "JIREH" | "MYSTERIO" | "RAPHA" }
  | {
      kind: "auxiliary";
      auxiliary:
        | "choir" | "ushering_hospitality" | "media_publicity" | "prayer_force" | "protocol"
        | "evangelism_followup" | "church_pillars" | "welfare" | "golden_age" | "lydia_ladies" | "bible_study_teacher";
      groupId: string | null;
    }
  | { kind: "guest_preacher"; scheduleId: string; serviceDate: string }
  | { kind: "unscoped_restricted" };
