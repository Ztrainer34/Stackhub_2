import { jsonLdString } from "@/lib/json-ld";

/** Renders one structured-data block. Server component: nothing ships to the browser. */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />;
}
