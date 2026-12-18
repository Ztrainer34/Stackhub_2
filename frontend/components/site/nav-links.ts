import { Hammer, Layers, Library, Trophy } from "lucide-react";

import { HOME_ROUTES, SHOW_RANKING_LINKS, SHOW_STACKS_LINKS } from "@/lib/home/config";

/**
 * The site's main sections, the same for visitors and signed-in users: both
 * headers, the profile dropdown and the phone menus read this list. The icons
 * are only used where the other menu entries have one.
 */
export const NAV_LINKS = [
  { href: HOME_ROUTES.tools, label: "Tools", icon: Hammer },
  ...(SHOW_RANKING_LINKS ? [{ href: HOME_ROUTES.rankings, label: "Rankings", icon: Trophy }] : []),
  { href: HOME_ROUTES.playbooks, label: "Playbooks", icon: Library },
  ...(SHOW_STACKS_LINKS ? [{ href: HOME_ROUTES.stacks, label: "Stacks", icon: Layers }] : []),
];
