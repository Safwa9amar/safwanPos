import type { OnlineOnlyControl } from "@/lib/offline/online-only-controls";

/** Controls of the `settings` pages that need internet (each wrapped in `<OnlineOnly>` / `<NeedsInternet>` / hidden offline). Owned by the settings area agent. */
export const settingsControls: readonly OnlineOnlyControl[] = [
  { id: "backup_page", label: "Download a backup / restore a backup", component: "src/app/settings/backup/page.tsx", calls: "GET /api/backup/*, POST /api/backup/restore", reason: "account", part: "settings" },
  { id: "account_delete", label: "Delete the Blink account", component: "src/app/account/delete/page.tsx", calls: "requestAccountDeletion", reason: "account", part: "settings" },
  { id: "profile_save", label: "Save the owner's profile", component: "src/components/account/profile-form.tsx", calls: "updateProfile", reason: "account", part: "settings" },
  { id: "profile_avatar", label: "Upload the owner's photo", component: "src/components/account/profile-form.tsx", calls: "uploadAvatar", reason: "file_or_network", part: "settings" },
  { id: "profile_pin", label: "Set or change the owner's PIN", component: "src/components/settings/profile-page-client.tsx", calls: "setupPin / changePin", reason: "account", part: "settings" },
  { id: "review_resolve", label: "Resolve a review item (checked, keep mine, keep theirs)", component: "src/components/sync/review-list.tsx", calls: "resolveReviewItem / keepMineReviewItem", reason: "server_service", part: "settings" },
  { id: "staff_manage", label: "Add, edit, set a PIN, switch off or delete a staff member", component: "src/components/settings/staff-page-client.tsx", calls: "upsertStaff / setStaffActive / deleteStaff", reason: "account", part: "settings" },
];
