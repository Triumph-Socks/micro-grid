import { useEffect, useState } from "react";
import { TopBar, OpeningConsole } from "./components/console";
import { ArchitectureSection, SchemaSection } from "./components/sections-core";
import { MatchingSection, TelemetrySection } from "./components/sections-eng";
import { RegulatorySection, Footer } from "./components/sections-ops";

const NAV = [
  { id: "console", label: "Live console", n: "▣" },
  { id: "architecture", label: "Architecture & data flow", n: "01" },
  { id: "schema", label: "Database & TS schema", n: "02" },
  { id: "matching", label: "Matching & pricing engine", n: "03" },
  { id: "telemetry", label: "IoT telemetry parser", n: "04" },
  { id: "regulatory", label: "Regulatory & edge cases", n: "05" },
];

function NavRail({ active }: { active: string }) {
  return (
    <nav className="hidden xl:flex fixed left-5 top-1/2 -translate-y-1/2 z-40 flex-col gap-1">
      {NAV.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          className={`group flex items-center gap-3 py-1.5 pr-3 transition-all ${
            active === item.id ? "translate-x-1" : ""
          }`}
        >
          <span
            className={`font-mono text-[10px] w-6 text-right transition-colors ${
              active === item.id ? "text-volt" : "text-mute group-hover:text-dim"
            }`}
          >
            {item.n}
          </span>
          <span
            className={`h-px transition-all duration-300 ${
              active === item.id ? "w-8 bg-volt" : "w-3 bg-line group-hover:w-5 group-hover:bg-dim"
            }`}
          />
          <span
            className={`font-mono text-[9.5px] tracking-[0.18em] uppercase transition-colors ${
              active === item.id ? "text-fog" : "text-mute opacity-0 group-hover:opacity-100 group-hover:text-dim"
            }`}
          >
            {item.label}
          </span>
        </a>
      ))}
      <div className="mt-4 pl-9 font-mono text-[9px] text-mute leading-relaxed">
        SPEC v0.9.3
        <br />
        REV C
      </div>
    </nav>
  );
}

export default function App() {
  const [islanded, setIslanded] = useState(false);
  const [freq, setFreq] = useState(50.01);
  const [active, setActive] = useState("console");

  useEffect(() => {
    const id = window.setInterval(() => {
      setFreq(50 + (Math.random() - 0.5) * (islanded ? 1.4 : 0.07));
    }, 1200);
    return () => window.clearInterval(id);
  }, [islanded]);

  useEffect(() => {
    const sections = NAV.map((n) => document.getElementById(n.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(e.target.id);
        }
      },
      { rootMargin: "-38% 0px -55% 0px" }
    );
    sections.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  return (
    <div className="relative min-h-screen">
      <div className="grid-overlay" />
      <div className="noise-overlay" />

      <TopBar islanded={islanded} onToggleMode={() => setIslanded((v) => !v)} freq={freq} />
      <NavRail active={active} />

      <main className="relative z-10">
        <OpeningConsole islanded={islanded} />
        <ArchitectureSection />
        <SchemaSection />
        <MatchingSection />
        <TelemetrySection />
        <RegulatorySection islanded={islanded} />
        <Footer />
      </main>
    </div>
  );
}
