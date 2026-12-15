import { useContext } from "react";
import { AnnounceContext } from "@/contexts/AnnouncerProvider";

/** Returns announce(message): show a short confirmation (see AnnouncerProvider). */
export function useAnnounce() {
  return useContext(AnnounceContext);
}
