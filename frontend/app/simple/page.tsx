import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
// import { SimpleEditor } from "@/components/tiptap-templates/simple/simple-editor"

export const metadata: Metadata = {
  title: "Editor test | StackHub",
  robots: NOINDEX,
};

export default function Page() {
  return <div></div>
  // return <SimpleEditor />
}
