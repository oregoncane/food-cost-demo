import { useSyncExternalStore } from "react";

export type GuideTab = "guide" | "usage" | "invoices" | "catalog";
export type Route =
  | { page: "home" }
  | { page: "guide"; tab: GuideTab }
  | { page: "count"; scope: "meat" | "full" | null };

const TAB_PATH: Record<GuideTab, string> = { guide: "", usage: "/usage", invoices: "/invoices", catalog: "/catalog" };
export const guideHref = (tab: GuideTab = "guide") => `#/order-guide${TAB_PATH[tab]}`;
export const countHref = (scope?: "meat" | "full") => `#/order-guide/count${scope ? `?scope=${scope}` : ""}`;

export function parseRoute(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "order-guide") return { page: "home" };
  if (parts[1] === "count") {
    const scope = new URLSearchParams(query).get("scope");
    return { page: "count", scope: scope === "meat" || scope === "full" ? scope : null };
  }
  const tab = (Object.keys(TAB_PATH) as GuideTab[]).find((t) => TAB_PATH[t] === (parts[1] ? `/${parts[1]}` : "")) ?? "guide";
  return { page: "guide", tab };
}

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
export const useHash = (): string => useSyncExternalStore(subscribe, () => window.location.hash, () => "");
