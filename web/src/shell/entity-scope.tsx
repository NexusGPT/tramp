import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { readPref, writePref } from "../app/local-pref";

const KEY = "tramp.entity";

export interface EntityScope {
  /** The company picked in the side menu, or null for all of them. */
  entityId: string | null;
  setEntityId: (id: string | null) => void;
}

const Ctx = createContext<EntityScope>({ entityId: null, setEntityId: () => undefined });

/** Holds the company picked in the side menu for every screen (`useEntityScope()`). */
export function EntityScopeProvider({ children }: { children: ReactNode }) {
  const [entityId, setId] = useState<string | null>(() => readPref("session", KEY));
  const setEntityId = useCallback((id: string | null) => {
    setId(id);
    writePref("session", KEY, id);
  }, []);
  const value = useMemo(() => ({ entityId, setEntityId }), [entityId, setEntityId]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useEntityScope(): EntityScope {
  return useContext(Ctx);
}
