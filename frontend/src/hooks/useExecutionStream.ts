"use client";

import { useEffect, useRef, useState } from "react";
import { getAccessToken, getApiBaseUrl } from "@/services/apiClient";
import type { ExecutionLog } from "@/types/api";

interface UseExecutionStreamOptions {
  executionId: string;
  enabled: boolean;
  initialSequence: number;
  onEvent: (log: ExecutionLog) => void;
  onStreamEnd?: () => void;
}

export function useExecutionStream({
  executionId,
  enabled,
  initialSequence,
  onEvent,
  onStreamEnd,
}: UseExecutionStreamOptions) {
  const [connected, setConnected] = useState(false);
  const seqRef = useRef(initialSequence);
  const onEventRef = useRef(onEvent);
  const onEndRef = useRef(onStreamEnd);

  onEventRef.current = onEvent;
  onEndRef.current = onStreamEnd;

  useEffect(() => {
    if (initialSequence > seqRef.current) {
      seqRef.current = initialSequence;
    }
  }, [initialSequence]);

  useEffect(() => {
    if (!enabled || !executionId) {
      setConnected(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    async function connect() {
      try {
        const token = await getAccessToken();
        const resp = await fetch(
          `${getApiBaseUrl()}/executions/${executionId}/events?since_sequence=${seqRef.current}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }
        );
        if (!resp.ok || !resp.body) {
          setConnected(false);
          return;
        }
        setConnected(true);

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(":")) continue;
            const lines = frame.split("\n");
            let eventName = "message";
            let dataLine = "";
            for (const line of lines) {
              if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLine += line.slice(5).trim();
              }
            }
            if (eventName === "stream_end") {
              onEndRef.current?.();
              continue;
            }
            if (dataLine) {
              try {
                const parsed = JSON.parse(dataLine) as ExecutionLog;
                if (typeof parsed.sequence_no === "number") {
                  seqRef.current = Math.max(seqRef.current, parsed.sequence_no);
                }
                onEventRef.current(parsed);
              } catch {
                // Ignore malformed partial frames
              }
            }
          }
        }
      } catch {
        // Closed or aborted cleanly
      } finally {
        if (!cancelled) setConnected(false);
      }
    }

    connect();
    return () => {
      cancelled = true;
      controller.abort();
      setConnected(false);
    };
  }, [executionId, enabled]);

  return { connected };
}
