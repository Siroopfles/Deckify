import { useCallback, useEffect, useRef, useState } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { FeatureStatus, normalizeFeatureStatuses } from "../../contracts/types";

const backendGetFeatureStatuses = rpcClient.getFeatureStatuses;

export function useFeatureStatuses(externalStatuses?: FeatureStatus[]) {
  const [featureStatuses, setFeatureStatuses] = useState<FeatureStatus[]>(() => externalStatuses ?? []);
  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (externalStatuses !== undefined) {
      setFeatureStatuses(externalStatuses);
    }
  }, [externalStatuses]);

  const refreshFeatureStatuses = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      const res = await backendGetFeatureStatuses();
      const next = normalizeFeatureStatuses(res);
      if (mountedRef.current && seq === fetchSeqRef.current && next.length > 0) {
        setFeatureStatuses(next);
      }
      return next;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    if (externalStatuses !== undefined) return;
    let active = true;
    void (async () => {
      try {
        const res = await backendGetFeatureStatuses();
        const next = normalizeFeatureStatuses(res);
        if (active && next.length > 0) {
          setFeatureStatuses(next);
        }
      } catch {
        // Best-effort: fallback to default-enabled when backend RPC is unavailable
      }
    })();

    const onQuarantined = (payload: unknown) => {
      if (!active) return;
      const p = payload as { feature_id?: string; last_error?: string } | undefined;
      if (p?.feature_id) {
        setFeatureStatuses((prev) =>
          prev.map((item) =>
            item.feature_id === p.feature_id
              ? { ...item, quarantined: true, running: false, last_error: p.last_error ?? item.last_error }
              : item
          )
        );
      }
      void refreshFeatureStatuses();
    };

    const listener = addEventListener<[unknown]>("feature_quarantined", onQuarantined);
    return () => {
      active = false;
      removeEventListener("feature_quarantined", listener);
    };
  }, [externalStatuses, refreshFeatureStatuses]);

  return { featureStatuses, setFeatureStatuses, refreshFeatureStatuses };
}
