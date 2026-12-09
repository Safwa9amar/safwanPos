"use client";

import { useActor } from "@/hooks/use-permission";
import { useEffect, useMemo, useState } from "react";
import { Keyboard, RotateCcw, Search, X } from "lucide-react";

import { useNavStatus } from "@/components/shell/use-nav-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setShortcutRecording, useIsMac, useShortcuts } from "@/hooks/use-shortcuts";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { FEATURES } from "@/lib/features";
import { navForRole } from "@/lib/nav-model";
import { FIXED_SHORTCUTS, SHORTCUT_ACTIONS, SHORTCUT_SCOPES, comboLabels, comboOf, comboProblem, conflictFor, navShortcutId, type ShortcutAction } from "@/lib/shortcuts/model";
import { cn } from "@/lib/utils";

/** A combo drawn as key caps. */
function Keys({ combo, mac, muted }: { combo: string; mac: boolean; muted?: boolean }) {
  const { t } = useTranslation();
  if (!combo) return <span className="text-sm text-muted-foreground">{t("shortcuts.none" as never)}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1" dir="ltr">
      {comboLabels(combo, mac).map((k, i) => (
        <kbd key={i} className={cn("min-w-7 rounded-lg border border-b-2 bg-card px-2 py-1 text-center font-sans text-xs font-bold shadow-sm", muted && "text-muted-foreground")}>
          {k}
        </kbd>
      ))}
    </span>
  );
}

/**
 * /settings/shortcuts: every keyboard shortcut of the POS, grouped by screen. Click "Change", press the new
 * keys, done. The bindings belong to this PC (another till keeps its own), so nothing is sent to the server
 * and the screen works offline.
 */
export function ShortcutsSettingsClient() {
  const { t } = useTranslation();
  const tr = t as unknown as (key: string, o?: Record<string, unknown>) => string;
  const { toast } = useToast();
  const { overrides, combos, setCombo, resetAll } = useShortcuts();
  const mac = useIsMac();
  const actor = useActor();
  const flexyOn = useNavStatus()?.flexy === true;
  /** The sidebar links this person has: only those can be given keys here. */
  const navIds = useMemo(
    () => new Set(navForRole(actor, FEATURES, { flexy: flexyOn }).flatMap((a) => a.pages.map((p) => navShortcutId(p.href)))),
    [actor, flexyOn]
  );
  const [query, setQuery] = useState("");
  /** The action whose new keys are being recorded. */
  const [recordingId, setRecordingId] = useState<string | null>(null);
  /** Why the last keys pressed were refused. */
  const [problem, setProblem] = useState<string | null>(null);

  // While recording: the next real key press becomes the binding. Esc cancels. Other shortcuts are paused.
  useEffect(() => {
    if (!recordingId) return;
    setShortcutRecording(true);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingId(null);
        setProblem(null);
        return;
      }
      const combo = comboOf(e);
      if (!combo) return; // only Ctrl / Alt / Shift so far
      const bad = comboProblem(combo, SHORTCUT_ACTIONS.find((a) => a.id === recordingId)?.plain);
      if (bad) return setProblem(tr(`shortcuts.problem.${bad}`));
      const clash = conflictFor(recordingId, combo, overrides);
      if (clash) return setProblem(tr("shortcuts.problem.conflict", { action: tr(clash.labelKey) }));
      setCombo(recordingId, combo);
      setRecordingId(null);
      setProblem(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      setShortcutRecording(false);
    };
    // `tr` is stable enough for the lifetime of one recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordingId, overrides, setCombo]);

  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      SHORTCUT_SCOPES.map((scope) => ({
        scope,
        actions: SHORTCUT_ACTIONS.filter((a) => a.scope === scope && (a.scope !== "sidebar" || navIds.has(a.id)) && (!q || tr(a.labelKey).toLowerCase().includes(q) || comboLabels(combos[a.id], mac).join("+").toLowerCase().includes(q))),
        fixed: q ? [] : FIXED_SHORTCUTS.filter((f) => f.scope === scope),
      })).filter((g) => g.actions.length > 0 || g.fixed.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, combos, mac, t, navIds]
  );
  const changed = Object.keys(overrides).length;

  const row = (a: ShortcutAction) => {
    const recording = recordingId === a.id;
    const isChanged = a.id in overrides;
    return (
      <li key={a.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 first:border-t-0", recording && "bg-primary/5")}>
        <div className="min-w-0 flex-1 basis-48">
          <div className="font-semibold">{tr(a.labelKey)}</div>
          {isChanged && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {tr("shortcuts.default")} <Keys combo={a.combo} mac={mac} muted />
            </div>
          )}
          {recording && problem && <p className="mt-1 text-xs font-semibold text-destructive" role="alert">{problem}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {recording ? (
            <span className="animate-pulse rounded-lg border border-dashed border-primary px-3 py-1.5 text-sm font-semibold text-primary" role="status">
              {tr("shortcuts.press")}
            </span>
          ) : (
            <Keys combo={combos[a.id]} mac={mac} />
          )}
          {recording ? (
            <Button size="sm" variant="ghost" onClick={() => { setRecordingId(null); setProblem(null); }}>
              {tr("shortcuts.cancel")}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={() => { setProblem(null); setRecordingId(a.id); }}>
                {tr("shortcuts.change")}
              </Button>
              {combos[a.id] && (
                <Button size="icon" variant="ghost" className="h-9 w-9" title={tr("shortcuts.off")} aria-label={`${tr("shortcuts.off")}: ${tr(a.labelKey)}`} onClick={() => setCombo(a.id, "")}>
                  <X className="h-4 w-4" />
                </Button>
              )}
              {isChanged && (
                <Button size="icon" variant="ghost" className="h-9 w-9" title={tr("shortcuts.reset")} aria-label={`${tr("shortcuts.reset")}: ${tr(a.labelKey)}`} onClick={() => {
                  const clash = conflictFor(a.id, a.combo, { ...overrides, [a.id]: a.combo });
                  if (clash) return toast({ variant: "destructive", title: tr("shortcuts.problem.conflict", { action: tr(clash.labelKey) }) });
                  setCombo(a.id, null);
                }}>
                  <RotateCcw className="h-4 w-4" />
                </Button>
              )}
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 font-headline text-2xl font-extrabold"><Keyboard className="h-6 w-6 shrink-0" /> {tr("shortcuts.title")}</h1>
          <p className="text-muted-foreground">{tr("shortcuts.subtitle")}</p>
        </div>
        <Button variant="outline" disabled={changed === 0} onClick={() => { resetAll(); toast({ title: tr("shortcuts.resetDone") }); }}>
          <RotateCcw className="me-2 h-4 w-4" /> {tr("shortcuts.resetAll")}
        </Button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder={tr("shortcuts.search")} className="ps-9" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <p className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">{tr("shortcuts.hint")}</p>

      {groups.length === 0 && <p className="empty-text py-10 text-center text-muted-foreground">{tr("shortcuts.noMatch")}</p>}

      {groups.map((g) => (
        <section key={g.scope} aria-label={tr(`shortcuts.scope.${g.scope}`)}>
          <h2 className="mb-2 px-1 text-sm font-extrabold text-muted-foreground">{tr(`shortcuts.scope.${g.scope}`)}</h2>
          <ul className="overflow-hidden rounded-2xl border bg-card">
            {g.actions.map(row)}
            {g.fixed.map((f) => (
              <li key={f.combo} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-muted-foreground first:border-t-0">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="font-semibold">{tr(f.labelKey)}</div>
                  <div className="text-xs">{tr("shortcuts.fixedNote")}</div>
                </div>
                <span className="inline-flex gap-1" dir="ltr"><kbd className="rounded-lg border border-b-2 bg-card px-2 py-1 font-sans text-xs font-bold">{f.combo}</kbd></span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
