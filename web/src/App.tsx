import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Bot,
  Camera,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lightbulb,
  Mic,
  OctagonAlert,
  Send,
  Square,
  Upload,
  Wrench,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AudioCard } from "@/components/AudioCard";
import { CitedText } from "@/components/CitedText";
import { DtcCard } from "@/components/DtcCard";
import { ResultCard } from "@/components/ResultCard";
import { UrgencyBanner, pickUrgency, type Urgency } from "@/components/UrgencyBanner";
import { VehicleBar, type Vehicle } from "@/components/VehicleBar";
import {
  dtc as dtcLookup,
  light as lightLookup,
  perceiveAudio,
  perceiveImage,
  search,
  llm,
  LLM_MODEL,
  type AudioLabel,
  type DtcRecord,
  type DetectedLight,
  type LightRule,
  type SearchHit,
} from "@/lib/api";
import { DIAGNOSE_SYSTEM, REWRITE_SYSTEM, parseRewrite, rewriteUser } from "@/lib/prompts";
import { cn } from "@/lib/utils";

interface Msg {
  id: string;
  role: "user" | "assistant";
  text: string;
  imageUrl?: string;
  audioName?: string;
  lightLabel?: string;
  // assistant payload
  diagnosis?: string;
  hits?: SearchHit[];
  dtcs?: DtcRecord[];
  urgency?: Urgency | null;
  audio?: AudioLabel | null;
  vision?: string | null;
  meta?: { filter_used: string | null; ms?: number; expansion?: string[] };
  error?: string;
  phase?: "perceive" | "rewrite" | "search" | "diagnose" | null;
  busy?: boolean;
}

interface Attachment {
  image?: { file: File; url: string };
  audio?: { file: Blob; name: string };
}

const SUGGESTIONS = [
  "Voyant orange moteur allumé au ralenti",
  "Bruit de clic au démarrage, ne démarre pas",
  "La voiture surchauffe en roulant",
  "P0301 — voyant moteur",
];

const LIGHT_COLOURS: { id: string; label: string; cls: string }[] = [
  { id: "red", label: "rouge", cls: "bg-red-500" },
  { id: "amber", label: "orange", cls: "bg-amber-500" },
  { id: "green", label: "vert", cls: "bg-emerald-500" },
  { id: "blue", label: "bleu", cls: "bg-sky-500" },
  { id: "white", label: "blanc", cls: "bg-zinc-200" },
];

function uid() {
  return Math.random().toString(36).slice(2);
}

const PHASE_LABEL: Record<NonNullable<Msg["phase"]>, string> = {
  perceive: "Analyse de la photo / du son…",
  rewrite: "Reformulation de la recherche…",
  search: "Recherche dans les manuels…",
  diagnose: "Rédaction du diagnostic…",
};

export default function App() {
  const [vehicle, setVehicle] = useState<Vehicle>({ make: "Toutes", model: "", year: "" });
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [running, setRunning] = useState(false);
  const [attach, setAttach] = useState<Attachment>({});
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [lightOpen, setLightOpen] = useState(false);
  const [lightName, setLightName] = useState("");
  const [lightColour, setLightColour] = useState<string | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const imgCaptureRef = useRef<HTMLInputElement>(null);
  const audInputRef = useRef<HTMLInputElement>(null);
  const [attachMenu, setAttachMenu] = useState<"audio" | "image" | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.ok)
      .then(setApiOnline)
      .catch(() => setApiOnline(false));
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const patch = (id: string, fn: (m: Msg) => Msg) =>
    setMsgs((ms) => ms.map((m) => (m.id === id ? fn(m) : m)));

  function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setAttachMenu(null);
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then(async (stream) => {
        const rec = new MediaRecorder(stream);
        const parts: BlobPart[] = [];
        rec.ondataavailable = (e) => parts.push(e.data);
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          setAttach((a) => ({
            ...a,
            audio: { file: new Blob(parts, { type: rec.mimeType || "audio/webm" }), name: `enregistrement ${new Date().toLocaleTimeString("fr", { hour: "2-digit", minute: "2-digit" })}.webm`, },
          }));
        };
        recorderRef.current = rec;
        rec.start();
        setRecSecs(0);
        setRecording(true);
      })
      .catch(() => setAttachMenu(null));
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  async function send(raw: string) {
    const text = raw.trim();
    if ((!text && !attach.audio && !attach.image) || running) return;
    const userText = text || (attach.audio ? "Quel est l'état du moteur ?" : attach.image ? "Regardez mon tableau de bord" : "");
    setInput("");
    const light = lightName.trim()
      ? { name: lightName.trim(), colour: lightColour ?? undefined }
      : undefined;
    setLightName("");
    setLightColour(null);
    setLightOpen(false);
    const att = attach;
    setAttach({});
    setRunning(true);

    const userMsg: Msg = {
      id: uid(),
      role: "user",
      text: userText,
      imageUrl: att.image?.url,
      audioName: att.audio?.name,
      lightLabel: light ? `${light.name}${light.colour ? ` (${light.colour})` : ""}` : undefined,
    };
    const botId = uid();
    const bot: Msg = { id: botId, role: "assistant", text: "", busy: true, phase: "perceive" };
    setMsgs((m) => [...m, userMsg, bot]);

    const vLabel =
      vehicle.make === "Toutes" ? "unknown" : [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(" ");

    try {
      // 1) perception (audio / image) + 2) rewrite, in parallel
      const [audioRes, imageRes, rewriteRaw] = await Promise.all([
        att.audio ? perceiveAudio(att.audio.file, att.audio.name).catch(() => null) : Promise.resolve(null),
        att.image ? perceiveImage(att.image.file, "dashboard.jpg").catch(() => null) : Promise.resolve(null),
        llm(REWRITE_SYSTEM, rewriteUser(text || userText, vLabel), { temperature: 0.1, maxTokens: 1024 }).catch(
          () => null,
        ),
      ]);
      const rw = rewriteRaw ? parseRewrite(rewriteRaw) : null;
      const audio = audioRes?.ok ? audioRes : null;
      const imageLights: DetectedLight[] = imageRes?.ok ? imageRes.lights : [];
      const visionNote = att.image
        ? imageRes
          ? imageLights.length > 0
            ? `Voyants détectés sur la photo: ${imageLights.map((l) => `${l.name} (${l.colour})`).join(", ")}.`
            : "Aucun voyant allumé détecté sur la photo."
          : "Photo jointe (pas de détection automatique: sélectionnez le voyant manuellement)."
        : null;

      const queries = rw?.queries?.length ? rw.queries : [text || userText];
      const yearNum = vehicle.year ? parseInt(vehicle.year, 10) : null;

      // 3) search
      patch(botId, (m) => ({ ...m, phase: "search", audio, vision: visionNote }));
      const res = await search({
        query: text || userText,
        queries,
        make: vehicle.make === "Toutes" ? undefined : vehicle.make,
        model: vehicle.model || undefined,
        year: yearNum,
        doc_types: rw?.doc_types?.length ? rw.doc_types : undefined,
        limit: 5,
      });

      // structured lookups: DTC + lights (user-picked first, then photo-detected, then LLM)
      const dtcs: DtcRecord[] = [...res.dtc];
      const seenDtc = new Set(dtcs.map((d) => d.code));
      for (const code of rw?.dtc_codes ?? []) {
        if (seenDtc.has(code)) continue;
        try {
          const r = await dtcLookup(code);
          dtcs.push(r);
          seenDtc.add(code);
        } catch { /* non-blocking */ }
      }
      const lightInputs = [
        light ? { name: light.name, colour: light.colour ?? "" } : null,
        ...imageLights.map((l) => ({ name: l.name, colour: l.colour })),
        ...(rw?.lights ?? []),
      ].filter(Boolean) as { name: string; colour?: string }[];
      const seenLight = new Set<string>();
      const lights: LightRule[] = [];
      for (const l of lightInputs) {
        const k = `${l.name.toLowerCase()}:${l.colour ?? ""}`;
        if (seenLight.has(k)) continue;
        seenLight.add(k);
        try {
          lights.push(await lightLookup(l.name, l.colour));
        } catch { /* non-blocking */ }
      }

      const hits = res.results;
      const urgency = pickUrgency(lights);
      const meta = { filter_used: res.filter_used ?? null, ms: res.ms, expansion: res.expansion_terms ?? [] };

      // 4) diagnose
      patch(botId, (m) => ({ ...m, phase: "diagnose", hits, dtcs, urgency, meta }));
      const diagnosis = await llm(
        DIAGNOSE_SYSTEM,
        buildDiagnosePrompt(text || userText, vLabel, hits, dtcs, urgency, audio, visionNote, light),
        { temperature: 0.1, maxTokens: 2048 },
      ).catch(() => "");

      patch(botId, (m) => ({
        ...m,
        diagnosis: diagnosis || undefined,
        phase: null,
        busy: false,
        error: hits.length === 0 && !audio ? "Aucun passage pertinent trouvé dans les manuels." : undefined,
      }));
    } catch (e) {
      patch(botId, (m) => ({
        ...m,
        busy: false,
        phase: null,
        error: e instanceof Error ? e.message : "Erreur lors de la recherche.",
      }));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mx-auto flex h-full max-w-2xl flex-col">
      {/* Header */}
      <header className="shrink-0 border-b border-border/60 bg-background/85 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-md">
        <div className="mb-3 flex items-center gap-2.5">
          <div className="elev-1 flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Wrench className="size-4.5" />
          </div>
          <div className="leading-tight">
            <h1 className="text-[15px] font-bold tracking-[-0.02em]">Garage Augmenté</h1>
            <p className="text-[11px] text-muted-foreground">Pré-diagnostic auto · manuels constructeurs</p>
          </div>
          <div className="ml-auto flex items-center gap-1.5 rounded-full border border-border/60 bg-secondary/60 px-2.5 py-1">
            <span
              className={cn(
                "size-1.5 rounded-full",
                apiOnline === null && "bg-muted-foreground",
                apiOnline === true && "bg-success",
                apiOnline === false && "bg-destructive",
              )}
            />
            <span className="text-[10px] font-semibold tracking-wide text-muted-foreground">
              {apiOnline === null ? "…" : apiOnline ? "RAG en ligne" : "RAG hors ligne"}
            </span>
          </div>
        </div>
        <VehicleBar value={vehicle} onChange={setVehicle} disabled={running} />
      </header>

      {/* Chat */}
      <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto px-4 py-5">
        {msgs.length === 0 ? (
          <EmptyState onPick={send} />
        ) : (
          msgs.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="msg-in flex justify-end">
                <div className="max-w-[85%] space-y-2">
                  {m.imageUrl && (
                    <img
                      src={m.imageUrl}
                      alt="tableau de bord"
                      className="elev-1 ml-auto max-h-48 rounded-xl rounded-br-sm object-cover"
                    />
                  )}
                  {(m.audioName || m.lightLabel || m.text) && (
                    <div className="space-y-1.5 rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm font-medium text-primary-foreground elev-1">
                      {m.text && <p>{m.text}</p>}
                      {m.audioName && (
                        <p className="flex items-center gap-1.5 text-[12px] font-semibold opacity-90">
                          <AudioLines className="size-3.5" /> {m.audioName}
                        </p>
                      )}
                      {m.lightLabel && (
                        <p className="flex items-center gap-1.5 text-[12px] font-semibold opacity-90">
                          <Lightbulb className="size-3.5" /> voyant {m.lightLabel}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <AssistantMsg key={m.id} m={m} />
            ),
          )
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-border/60 bg-background/85 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md">
        {/* attachments preview */}
        {(attach.image || attach.audio) && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {attach.image && (
              <div className="chip-in relative">
                <img src={attach.image.url} alt="aperçu" className="h-14 w-14 rounded-lg border border-border object-cover" />
                <button
                  onClick={() => setAttach((a) => ({ ...a, image: undefined }))}
                  className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background elev-1"
                  aria-label="Retirer la photo"
                >
                  <X className="size-3" />
                </button>
              </div>
            )}
            {attach.audio && (
              <div className="chip-in flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 py-1.5 pl-3 pr-1.5 text-[12px] font-medium">
                <AudioLines className="size-3.5 text-primary" />
                {attach.audio.name}
                <button
                  onClick={() => setAttach((a) => ({ ...a, audio: undefined }))}
                  className="flex size-5 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                  aria-label="Retirer l'enregistrement"
                >
                  <X className="size-3" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* light picker */}
        {lightOpen && (
          <div className="chip-in mb-2 space-y-2 rounded-xl border border-border bg-card p-2.5">
            <Input
              className="h-8 text-xs"
              placeholder="Nom du voyant (huile, moteur, airbag, ESP…)"
              value={lightName}
              onChange={(e) => setLightName(e.target.value)}
            />
            <div className="flex items-center gap-1.5">
              {LIGHT_COLOURS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setLightColour(lightColour === c.id ? null : c.id)}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors",
                    lightColour === c.id
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className={cn("size-2.5 rounded-full", c.cls)} />
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* suggestions */}
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => send(s)}
              disabled={running}
              className="shrink-0 rounded-full border border-border bg-secondary/50 px-3 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>

        {attachMenu && (
          <div className="mb-2 grid gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-lg shadow-black/40">
            {attachMenu === "image" ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10 w-full justify-start gap-2.5 text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setAttachMenu(null);
                    imgCaptureRef.current?.click();
                  }}
                >
                  <Camera className="size-4.5" /> Prendre une photo
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10 w-full justify-start gap-2.5 text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setAttachMenu(null);
                    imgInputRef.current?.click();
                  }}
                >
                  <ImageIcon className="size-4.5" /> Choisir dans la galerie
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10 w-full justify-start gap-2.5 text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setAttachMenu(null);
                    startRecording();
                  }}
                >
                  <Mic className="size-4.5" /> Enregistrer le son
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10 w-full justify-start gap-2.5 text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setAttachMenu(null);
                    audInputRef.current?.click();
                  }}
                >
                  <Upload className="size-4.5" /> Choisir un fichier audio
                </Button>
              </>
            )}
          </div>
        )}

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              variant={attachMenu === "image" ? "secondary" : "ghost"}
              size="icon"
              className={cn("size-10 shrink-0 rounded-xl", attachMenu !== "image" && "text-muted-foreground")}
              onClick={() => setAttachMenu((m) => (m === "image" ? null : "image"))}
              disabled={running}
              aria-label="Ajouter une image (photo ou fichier)"
            >
              <Camera className="size-4.5" />
            </Button>
            <Button
              type="button"
              variant={recording ? "destructive" : attachMenu === "audio" ? "secondary" : "ghost"}
              size="icon"
              className={cn("size-10 shrink-0 rounded-xl", !recording && attachMenu !== "audio" && "text-muted-foreground")}
              onClick={recording ? stopRecording : () => setAttachMenu((m) => (m === "audio" ? null : "audio"))}
              disabled={running}
              aria-label={recording ? `Arrêter l'enregistrement (${recSecs}s)` : "Son du moteur (enregistrement ou fichier)"}
            >
              {recording ? <Square className="size-4" /> : <Mic className="size-4.5" />}
            </Button>
            <Button
              type="button"
              variant={lightOpen ? "secondary" : "ghost"}
              size="icon"
              className={cn("size-10 shrink-0 rounded-xl", !lightOpen && "text-muted-foreground")}
              onClick={() => setLightOpen((v) => !v)}
              disabled={running}
              aria-label="Signaler un voyant"
            >
              <Lightbulb className="size-4.5" />
            </Button>
          </div>
          <Input
            className="h-11 flex-1 rounded-2xl border-border bg-secondary/50 text-sm"
            placeholder={recording ? `Enregistrement… ${recSecs}s` : "Décrivez le problème (FR / EN / derja)"}
            value={input}
            disabled={running || recording}
            onChange={(e) => setInput(e.target.value)}
          />
          <Button
            type="submit"
            size="icon"
            className="size-11 shrink-0 rounded-2xl transition-transform active:scale-95"
            disabled={running || recording || (!input.trim() && !attach.audio && !attach.image && !lightName.trim())}
          >
            {running ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
          </Button>
        </form>

        {/* hidden inputs */}
        <input
          ref={imgInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setAttach((a) => ({ ...a, image: { file: f, url: URL.createObjectURL(f) } }));
            e.target.value = "";
          }}
        />
        <input
          ref={imgCaptureRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setAttach((a) => ({ ...a, image: { file: f, url: URL.createObjectURL(f) } }));
            e.target.value = "";
          }}
        />
        <input
          ref={audInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setAttach((a) => ({ ...a, audio: { file: f, name: f.name } }));
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}

function buildDiagnosePrompt(
  text: string,
  vehicle: string,
  hits: SearchHit[],
  dtcs: DtcRecord[],
  urgency: Urgency | null,
  audio: AudioLabel | null,
  visionNote: string | null,
  userLight: { name: string; colour?: string } | undefined,
): string {
  const parts: string[] = [];
  parts.push(`Véhicule: ${vehicle || "inconnu"}`);
  parts.push(`Message du client: "${text}"`);
  if (audio) {
    parts.push(
      `Analyse audio du son moteur (modèle AST): ${audio.label} (confiance ${(audio.confidence * 100).toFixed(0)}%) — ${audio.description}.`,
    );
  }
  if (visionNote) parts.push(visionNote);
  if (userLight) parts.push(`Voyant signalé par le client: ${userLight.name}${userLight.colour ? ` (${userLight.colour})` : ""}.`);
  parts.push("");
  parts.push(hits.length ? `Passages du manuel (${hits.length}):` : "Aucun passage pertinent trouvé dans le manuel.");
  hits.forEach((h, i) => {
    const c = h.citation;
    const cite = c ? ` [manuel ${c.make} ${c.model} p.${c.page ?? "?"}]` : "";
    parts.push(`[S${i + 1}]${cite}\n${(h.text ?? "").slice(0, 900)}`);
  });
  if (dtcs.length) {
    parts.push("");
    parts.push("Codes DTC (OBDex):");
    for (const d of dtcs.filter((d) => d.found)) {
      parts.push(
        `- ${d.code} ${d.title ?? ""}: ${d.description ?? ""}` +
          (d.common_causes?.length ? ` (causes: ${d.common_causes.slice(0, 3).map((c) => c.cause).join("; ")})` : ""),
      );
    }
  }
  if (urgency) {
    parts.push("");
    parts.push(`Règle d'urgence (voyant): ${urgency.label} — ${urgency.message}`);
  }
  parts.push("");
  parts.push("Rappel: si un voyant rouge est mentionné, commence par le message d'arrêt.");
  return parts.join("\n");
}

function EmptyState({ onPick }: { onPick: (s: string) => void }) {
  return (
    <div className="msg-in space-y-5 pt-10">
      <div className="space-y-2 text-center">
        <div className="elev-2 mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          <Bot className="size-7" />
        </div>
        <h2 className="text-lg font-bold tracking-[-0.02em]">Comment puis-je vous aider ?</h2>
        <p className="mx-auto max-w-[30ch] text-[13px] leading-relaxed text-muted-foreground">
          Décrivez le symptôme, joignez une photo du tableau de bord ou enregistrez le son du moteur. Le
          diagnostic s'appuie sur les manuels constructeurs.
        </p>
      </div>
      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <FileText className="size-3" /> Exemples
        </p>
        <div className="grid gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => onPick(s)}
              className="rounded-xl border border-border bg-card px-3.5 py-3 text-left text-[13px] text-foreground/90 transition-colors hover:border-primary/40 hover:bg-accent/30"
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function AssistantMsg({ m }: { m: Msg }) {
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [howOpen, setHowOpen] = useState(false);
  const [expandedIdx, setExpandedIdx] = useState(0);
  const [pulseIdx, setPulseIdx] = useState<number | null>(null);
  const srcRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sources = m.hits ?? [];

  const jump = (i: number) => {
    if (i < 0 || i >= sources.length) return;
    setSourcesOpen(true);
    setExpandedIdx(i);
    setPulseIdx(i);
    requestAnimationFrame(() => srcRefs.current[i]?.scrollIntoView({ behavior: "smooth", block: "center" }));
    window.setTimeout(() => setPulseIdx((p) => (p === i ? null : p)), 2000);
  };

  return (
    <div className="msg-in flex justify-start">
      <div className="w-full space-y-3">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-full bg-secondary text-muted-foreground">
            <Wrench className="size-3.5" />
          </div>
          <span className="text-xs font-semibold tracking-wide text-muted-foreground">Garagiste IA</span>
          {m.busy && m.phase && (
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              {PHASE_LABEL[m.phase]}
            </span>
          )}
        </div>

        {m.busy && !m.diagnosis && m.phase !== "diagnose" && (
          <Card>
            <CardContent className="space-y-2 p-3.5">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-5/6" />
            </CardContent>
          </Card>
        )}

        {m.error && (
          <Card className="border-destructive/40 bg-destructive/10">
            <CardContent className="flex items-start gap-2 p-3.5 text-[13px]">
              <OctagonAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
              <span>
                <span className="font-semibold">Attention — </span>
                {m.error}
              </span>
            </CardContent>
          </Card>
        )}

        {m.urgency && !m.busy && <UrgencyBanner u={m.urgency} />}

        {m.diagnosis && (
          <Card className="elev-1">
            <CardContent className="space-y-2.5 p-4 text-[14px] leading-relaxed">
              {m.diagnosis.split("\n").map((line, i) => {
                const t = line.trim();
                if (!t) return null;
                if (/pré-diagnostic automatique/i.test(t)) {
                  return (
                    <p
                      key={i}
                      className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/8 px-3 py-2 text-xs font-medium leading-snug text-foreground/85"
                    >
                      <Wrench className="mt-px size-3.5 shrink-0 text-primary" />
                      {t}
                    </p>
                  );
                }
                return (
                  <p key={i}>
                    <CitedText text={t} hits={sources} onJump={jump} />
                  </p>
                );
              })}
            </CardContent>
          </Card>
        )}

        {m.audio && <AudioCard a={m.audio} />}

        {m.dtcs && m.dtcs.length > 0 && (
          <div className="space-y-2">
            {m.dtcs.map((d) => (
              <DtcCard key={d.code} rec={d} />
            ))}
          </div>
        )}

        {sources.length > 0 && (
          <div>
            <button
              onClick={() => setSourcesOpen((v) => !v)}
              className="mb-2 flex w-full items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            >
              <span className="flex items-center gap-1.5">
                <FileText className="size-3.5" /> Sources ({sources.length})
              </span>
              <ChevronDown className={cn("size-4 transition-transform duration-200", sourcesOpen && "rotate-180")} />
            </button>
            {sourcesOpen && (
              <div className="space-y-2">
                <p className="px-1 text-[11px] leading-snug text-muted-foreground/70">
                  Passages des manuels classés par pertinence (score = reranking bge-m3). Chaque [S#] du
                  diagnostic pointe vers un passage — survolez-le ou touchez-le pour l’ouvrir.
                </p>
                {sources.map((h, i) => (
                  <div
                    key={i}
                    ref={(el) => {
                      srcRefs.current[i] = el;
                    }}
                    className="scroll-mt-28"
                  >
                    <ResultCard hit={h} index={i} expanded={expandedIdx === i} active={pulseIdx === i} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {m.meta && !m.busy && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[10px] text-muted-foreground/80">
            <span>{m.meta.filter_used ? `filtre: ${m.meta.filter_used}` : "tous véhicules"}</span>
            {typeof m.meta.ms === "number" && (
              <span>· recherche {(m.meta.ms / 1000).toFixed(1).replace(".", ",")} s</span>
            )}
            <span>
              · {LLM_MODEL === "qwen3.5-9b-thinking" ? "Qwen 3.5 9B · thinking" : LLM_MODEL}
            </span>
            {m.meta.expansion?.length ? <span>· termes: {m.meta.expansion.slice(0, 3).join(", ")}</span> : null}
            <button
              type="button"
              onClick={() => setHowOpen((v) => !v)}
              className="ml-auto font-medium text-primary/80 underline-offset-2 transition-colors hover:text-primary hover:underline"
            >
              comment ça marche
            </button>
          </div>
        )}

        {howOpen && (
          <Card className="elev-1">
            <CardContent className="space-y-2 p-3.5 text-[12px] leading-relaxed text-muted-foreground">
              <p className="text-xs font-semibold text-foreground">Comment le diagnostic est construit</p>
              <p>
                <b className="text-foreground/85">1 · Perception.</b> Votre enregistrement est analysé localement
                par un modèle audio (9 classes de sons automobiles) ; rien ne quitte l’appareil.
              </p>
              <p>
                <b className="text-foreground/85">2 · Reformulation.</b> Votre message (FR / EN / derja) est
                reformulé par le modèle de langage local pour la recherche.
              </p>
              <p>
                <b className="text-foreground/85">3 · Recherche.</b> Recherche hybride (vecteurs denses + sparses)
                dans l’index Qdrant des manuels constructeurs, filtrée par votre véhicule, puis les passages
                sont ré-ordonnés par un reranker de pertinence.
              </p>
              <p>
                <b className="text-foreground/85">4 · Synthèse.</b> La réponse n’est construite qu’à partir des
                passages récupérés : chaque affirmation est reliée à son passage par [S#], avec le document et la
                page. Les codes DTC (OBD) et les règles d’urgence des voyants complètent la recherche.
              </p>
              <p className="text-[11px] text-muted-foreground/70">
                Une vérification automatique des affirmations par un modèle de décision calibré (d1-3B) est
                prévue ; aujourd’hui, la contrainte de citation porte seule cette fonction.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
