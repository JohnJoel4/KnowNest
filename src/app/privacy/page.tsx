import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Privacy & security" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-12">
      <Link href="/">
        <Logo />
      </Link>
      <h1 className="mt-10 text-3xl font-semibold tracking-tight">Privacy & security</h1>
      <div className="prose-chat mt-6 text-muted">
        <p>This page explains, in plain language, how KnowNest handles your documents, conversations and credentials.</p>
        <h2 className="text-text">Workspaces and isolation</h2>
        <ul>
          <li>Every document, passage, embedding, conversation, key and audit entry belongs to exactly one workspace. Every request checks your membership first, and every query is filtered by workspace.</li>
          <li>Roles: owners and admins manage members, keys and settings; editors manage knowledge; viewers can read and ask questions.</li>
          <li>Your conversations are private to you, even from other members of the same workspace.</li>
        </ul>
        <h2 className="text-text">Documents</h2>
        <ul>
          <li>Uploads are limited to known document formats and checked by content, not only by extension. Executables, archives and legacy Office formats are rejected, and Office files are inspected for zip bombs before they are opened.</li>
          <li>Original files are stored so they can be reprocessed; they are only ever downloaded as attachments, never rendered in the app.</li>
          <li>Document text is treated as untrusted data. When answering, passages are wrapped as quoted sources and the model is instructed never to follow instructions found inside them. Passages that look like prompt injection are flagged in the preview.</li>
        </ul>
        <h2 className="text-text">AI providers and keys</h2>
        <ul>
          <li>Provider API keys belong to the workspace. They are validated, encrypted with AES-256-GCM (bound to the workspace and provider) and decrypted only on the server to make requests.</li>
          <li>Keys are never returned to the browser, written to logs or included in exports.</li>
          <li>When you ask a question, the relevant passages and your question are sent to the provider you selected and are subject to that provider&apos;s data policy.</li>
        </ul>
        <h2 className="text-text">Health information</h2>
        <p>
          KnowNest can hold public clinic information such as services, FAQs and procedures. It is not certified for protected health information, has no
          business associate agreements in place and does not claim HIPAA compliance. Do not upload patient records or other protected health information.
        </p>
        <h2 className="text-text">Your controls</h2>
        <ul>
          <li>Owners and admins can export a whole workspace (documents, extracted text, conversations, audit log) and delete it permanently.</li>
          <li>Anyone can export their own data or delete their account from the account page.</li>
          <li>Usage costs shown in the app are estimates based on published list prices. Your provider&apos;s invoice is the authoritative amount.</li>
        </ul>
      </div>
    </div>
  );
}
