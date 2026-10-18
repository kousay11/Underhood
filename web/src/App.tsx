// UnderHood thin client — view state machine (PRD B, US43):
// welcome (persona) -> home -> wizard (5 steps) -> run (SSE stream + inline interrupt)
// -> result (urgency hero, For you / Mechanic, PDF). The browser owns no pipeline:
// it uploads, streams, answers the interrupt, renders.
import { useCallback, useState } from "react";
import { makeT, type Lang, type Persona } from "@/i18n";
import { listModels, type ModelsResponse } from "@/lib/api";
import type { DiagInput } from "@/lib/diag";
import type { ReportEvent } from "@/lib/report";
import Home from "./views/Home";
import ResultView from "./views/ResultView";
import RunView from "./views/RunView";
import Welcome from "./views/Welcome";
import Wizard, { type WizardInput } from "./views/Wizard";

export default function App() {
  const [lang, setLang] = useState<Lang>("fr");
  const [persona, setPersona] = useState<Persona>("driver");
  const [view, setView] = useState<"welcome" | "home" | "wizard" | "run" | "result">("welcome");
  const [input, setInput] = useState<WizardInput | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [report, setReport] = useState<ReportEvent | null>(null);
  const [models, setModels] = useState<ModelsResponse | null>(null);  const [llmOverride, setLlmOverride] = useState<string | null>(null);
  const [vlmOverride, setVlmOverride] = useState<string | null>(null);
  const t = makeT(lang);

  const loadModels = useCallback(async () => {
    try {
      setModels(await listModels());
    } catch {
      setModels(null); // the picker shows its error state
    }
  }, []);

  function launch(i: WizardInput) {
    setInput(i);
    setStartedAt(Date.now());
    setView("run");
  }

  function finishRun(r: ReportEvent) {
    setElapsedMs(Date.now() - startedAt);
    setReport(r);
    setView("result");
  }

  function reset() {
    setReport(null);
    setInput(null);
    setLlmOverride(null);
    setVlmOverride(null);
    setView("home");
  }

  const home = (
    <Home
      t={t}
      persona={persona}
      onPersona={setPersona}
      models={models}
      onOpenModels={() => void loadModels()}
      onModelPick={(role, m) => (role === "llm" ? setLlmOverride(m) : setVlmOverride(m))}
      onNew={() => setView("wizard")}
    />
  );

  if (view === "welcome")
    return (
      <Welcome
        t={t}
        lang={lang}
        onLang={setLang}
        onPick={(p) => {
          setPersona(p);
          setView("home");
        }}
      />
    );
  if (view === "home") return home;
  if (view === "wizard")
    return (
      <>
        {home}
        <Wizard t={t} onCancel={() => setView("home")} onLaunch={launch} />
      </>
    );
  if (view === "run" && input)
    return (
      <RunView
        t={t}
        lang={lang}
        input={input}
        llmOverride={llmOverride ?? undefined}
        vlmOverride={vlmOverride ?? undefined}
        onReport={finishRun}
        onExit={reset}
      />
    );
  if (view === "result" && report)
    return (
      <ResultView
        t={t}
        lang={lang}
        report={report}
        tapped={input?.lightCodes ?? []}
        startedAt={startedAt}
        elapsedMs={elapsedMs}
        photoUrl={input?.photoUrl}
        onNew={reset}
        onExit={reset}
      />
    );
  return home;
}

export type { DiagInput };
