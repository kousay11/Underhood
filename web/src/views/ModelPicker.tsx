// Model picker (US12/US13/US40): per-role allow-list + persisted default from the
// backend (GET /diag/models, POST /diag/models/default). A selection applies to the next
// diagnosis (per-conversation override); "Set default" persists it. The backend's 4xx on an
// unknown model (the allowed list) is displayed, not swallowed.
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { ApiError, setModelDefault, type ModelsResponse, type Role } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { PickerClose } from "./Home";

type T = (k: string) => string;

function RolePicker({
  t,
  role,
  models,
  onPick,
}: {
  t: T;
  role: Role;
  models: ModelsResponse;
  onPick: (role: Role, model: string) => void;
}) {
  const rm = models[role];
  const [selected, setSelected] = useState(rm.default);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  useEffect(() => setSelected(rm.default), [rm.default]);

  async function makeDefault() {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const r = await setModelDefault(role, selected);
      setOk(r.default);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold">{t(role === "llm" ? "mod.llm" : "mod.vlm")}</p>
      <div className="flex items-center gap-2">
        <Select value={selected} onValueChange={(v) => setSelected(v)}>
          <SelectTrigger className="h-9 flex-1 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {rm.allowed.map((m) => (
              <SelectItem key={m.model} value={m.model} className="text-xs">
                <span className="flex items-center gap-1.5">
                  {m.model}
                  {m.model === rm.default && <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{t("mod.default")}</Badge>}
                  {m.capabilities.includes("vision") && <Badge variant="outline" className="px-1.5 py-0 text-[10px]">{t("mod.vision")}</Badge>}
                  <span className="text-muted-foreground">· {m.source === "env" ? t("mod.sourceEnv") : t("mod.sourceLocal")}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <button
          type="button"
          onClick={() => onPick(role, selected)}
          className={cn(
            "shrink-0 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[11px] font-semibold text-primary",
            selected === rm.default && "opacity-50",
          )}
        >
          {t("mod.use")}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void makeDefault()}
          disabled={busy || selected === rm.default}
          className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary/50 px-2.5 py-1.5 text-[11px] font-semibold text-foreground/85 transition-colors hover:bg-secondary disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3 animate-spin" /> : <CheckCircle2 className="size-3" />}
          {t("mod.setDefault")}
        </button>
        {ok && <span className="text-[11px] text-success">✓ {t("mod.default")}: {ok}</span>}
      </div>
      {err && <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-[11px] leading-snug text-destructive-foreground">{err}</p>}
    </div>
  );
}

export default function ModelPicker({
  t,
  models,
  onPick,
  onRefresh,
  onClose,
}: {
  t: T;
  models: ModelsResponse | null;
  onPick: (role: Role, model: string) => void;
  onRefresh: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
      <div
        className="chip-in max-h-[80vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-border bg-card p-5 elev-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-mono text-sm font-bold uppercase tracking-[0.14em]">{t("mod.title")}</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="flex size-8 items-center justify-center rounded-full bg-secondary/60 text-muted-foreground hover:text-foreground"
              aria-label={t("mod.title")}
            >
              <RefreshCw className="size-3.5" />
            </button>
            <PickerClose onClick={onClose} />
          </div>
        </div>
        <p className="text-[12px] text-muted-foreground">{t("mod.loaded")}</p>
        {models ? (
          <div className="space-y-5">
            <RolePicker t={t} role="llm" models={models} onPick={onPick} />
            <RolePicker t={t} role="vlm" models={models} onPick={onPick} />
          </div>
        ) : (
          <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-[12px] text-warning">
            {t("run.error")} — /diag/models
          </p>
        )}
      </div>
    </div>
  );
}
