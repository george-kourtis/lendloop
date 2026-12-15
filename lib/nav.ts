import type { NavIconName } from "@/components/icons/NavIcon";

export type NavLink = {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar. */
  short: string;
  icon: NavIconName;
};

/** The main member pages, shown in the header (desktop) and tab bar (phones). */
export const NAV: NavLink[] = [
  { href: "/tools", label: "All tools", short: "Tools", icon: "grid" },
  { href: "/listings", label: "My listings", short: "Listings", icon: "tag" },
  { href: "/requests", label: "My requests", short: "Requests", icon: "send" },
  {
    href: "/incoming",
    label: "Incoming requests",
    short: "Incoming",
    icon: "inbox",
  },
];

/** True on the link's page and any page below it. */
export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
