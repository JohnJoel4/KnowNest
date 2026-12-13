import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  Building2,
  FileSearch,
  FileStack,
  Quote,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Stethoscope,
  UploadCloud,
  UtensilsCrossed,
  Users,
  Wrench,
} from "lucide-react";
import { Logo } from "@/components/ui/primitives";

const useCases = [
  { icon: UtensilsCrossed, title: "Restaurants", body: "Menus, ingredients and allergens, prices, opening hours, catering policies and FAQs." },
  { icon: Stethoscope, title: "Clinics", body: "Service descriptions, public FAQs and operating procedures for front-desk staff." },
  { icon: ShoppingBasket, title: "Supermarkets", body: "Product catalogues, price lists, weekly offers, inventory sheets and store policies." },
  { icon: Wrench, title: "Any business", body: "Manuals, product documentation, onboarding guides and internal knowledge bases." },
];

const steps = [
  { icon: Building2, title: "Create a workspace", body: "Name your business, pick a category and invite your team with role-based access." },
  { icon: UploadCloud, title: "Add your knowledge", body: "Drop in PDF, Word, Excel, CSV, Markdown or text files, or type information in directly." },
  { icon: FileSearch, title: "We index it", body: "Text is extracted, cleaned, split into sections and embedded for semantic and keyword search." },
  { icon: Quote, title: "Ask with citations", body: "Answers stream in with numbered citations that open the exact passage they came from." },
];

const features = [
  { icon: BookOpenCheck, title: "Grounded, cited answers", body: "Every fact links to its source passage. When the documents don't cover a question, KnowNest says so instead of guessing." },
  { icon: FileStack, title: "Real document management", body: "Collections, previews of extracted text, replace and reprocess, rename, search and clear processing errors." },
  { icon: Sparkles, title: "Hybrid retrieval", body: "pgvector semantic search fused with full-text keyword search, with per-document diversity and summarisation modes." },
  { icon: ShieldCheck, title: "Isolated and encrypted", body: "Strict workspace isolation, encrypted provider keys, upload validation, prompt-injection defences and audit logs." },
  { icon: Users, title: "Built for teams", body: "Owners, admins, editors and viewers. Each person's conversations stay private to them." },
  { icon: Building2, title: "Your models, your keys", body: "Answer with OpenAI, Anthropic or Google Gemini, and switch model per question." },
];

export default function Home() {
  return (
    <div className="min-h-dvh overflow-x-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[680px] bg-[radial-gradient(60%_60%_at_50%_0%,color-mix(in_srgb,var(--brand)_18%,transparent),transparent)]" />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="rounded-lg px-3 py-2 text-muted hover:text-text">
            Sign in
          </Link>
          <Link href="/register" className="rounded-xl bg-brand px-4 py-2 font-medium text-white shadow-sm shadow-brand/25 hover:bg-brand-strong">
            Get started
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-5 pt-14 pb-14 text-center sm:pt-24">
          <span className="inline-flex animate-fade-in items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted">
            <ShieldCheck className="size-3.5 text-brand" /> Workspace-isolated · cited answers · bring your own AI keys
          </span>
          <h1 className="mt-6 animate-slide-up text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Your business knowledge, <span className="bg-gradient-to-r from-brand to-[#5aa2ff] bg-clip-text text-transparent">answerable.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl animate-slide-up text-lg text-muted text-pretty">
            KnowNest turns menus, manuals, price lists and policies into an AI assistant that answers from your documents, cites every source, and admits when
            it doesn&apos;t know.
          </p>
          <div className="mt-8 flex animate-slide-up flex-wrap items-center justify-center gap-3">
            <Link href="/register" className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand px-6 font-medium text-white shadow-md shadow-brand/30 hover:bg-brand-strong">
              Create your knowledge base <ArrowRight className="size-4" />
            </Link>
            <Link href="/login" className="inline-flex h-12 items-center rounded-xl border border-border bg-surface px-6 font-medium hover:bg-surface-2">
              Sign in
            </Link>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-5 pb-12">
          <div className="animate-float-in rounded-3xl border border-border bg-surface p-3 shadow-2xl shadow-brand/10">
            <div className="grid gap-3 rounded-2xl bg-surface-2 p-4 sm:grid-cols-[1fr_260px] sm:p-6">
              <div className="space-y-4">
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-sm text-white">Are you open on Sunday, and do you have a vegan option?</div>
                <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-border bg-surface px-4 py-3 text-sm leading-relaxed">
                  Yes. On Sundays the restaurant is open <b>10:00 to 16:00</b> for brunch only <span className="cite-chip">1</span>. The menu&apos;s vegan option is the{" "}
                  <b>roasted cauliflower bowl ($14)</b>, which is also gluten-free <span className="cite-chip">2</span>.
                </div>
                <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-border bg-surface px-4 py-3 text-sm text-muted">
                  The documents don&apos;t mention private parties on Sundays, so I can&apos;t confirm that one.
                </div>
              </div>
              <div className="space-y-2 text-xs">
                <p className="font-medium text-muted">Sources</p>
                {[
                  ["1", "Opening hours.pdf", "p. 1 · Weekend hours"],
                  ["2", "Spring menu.docx", "Mains › Plant-based"],
                ].map(([n, t, s]) => (
                  <div key={n} className="rounded-xl border border-border bg-surface p-3">
                    <div className="flex items-center gap-2">
                      <span className="cite-chip">{n}</span>
                      <span className="truncate font-medium">{t}</span>
                    </div>
                    <p className="mt-1 text-muted">{s}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Not tied to one industry</h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-muted">If it&apos;s written down, your team and customers can ask about it.</p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {useCases.map((u) => (
              <div key={u.title} className="rounded-2xl border border-border bg-surface p-6">
                <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
                  <u.icon className="size-5" />
                </span>
                <h3 className="mt-4 font-semibold">{u.title}</h3>
                <p className="mt-1.5 text-sm text-muted">{u.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">From documents to answers in four steps</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.title} className="relative rounded-2xl border border-border bg-surface p-6">
                <span className="absolute top-5 right-5 text-xs font-semibold text-muted">0{i + 1}</span>
                <s.icon className="size-6 text-brand" />
                <h3 className="mt-4 font-semibold">{s.title}</h3>
                <p className="mt-1.5 text-sm text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Built like a product, not a demo</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="group rounded-2xl border border-border bg-surface p-6 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-brand/5">
                <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand transition group-hover:scale-105">
                  <f.icon className="size-5" />
                </span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-sm text-muted">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-5 pb-20">
          <div className="rounded-3xl bg-gradient-to-br from-brand to-[#3d7bff] p-8 text-white sm:p-12">
            <h2 className="text-2xl font-semibold sm:text-3xl">A note for healthcare teams</h2>
            <p className="mt-3 max-w-2xl text-white/85">
              KnowNest is suitable for public clinic information such as services, FAQs and procedures. It is <b>not</b> certified for protected health information
              and does not claim HIPAA compliance. Do not upload patient records.
            </p>
            <Link href="/privacy" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 font-medium text-brand hover:bg-white/90">
              Read the security overview <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>
      </main>
      <footer className="border-t border-border py-8 text-center text-sm text-muted">
        © {new Date().getFullYear()} John Joel Mota ·{" "}
        <Link className="hover:text-text" href="/privacy">
          Privacy & security
        </Link>
      </footer>
    </div>
  );
}
