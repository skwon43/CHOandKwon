type FollowState =
  | "loading"
  | "available"
  | "following"
  | "saving"
  | "error"
  | "expired";
type Entry = {
  state: FollowState;
  listeners: Set<() => void>;
  read?: AbortController;
};

// One room, shared by the stage card and any open music profile.
export function createVenueFollows() {
  const entries = new Map<string, Entry>();
  return (viewerId: string, artistId: string) => {
    const key = JSON.stringify([viewerId, artistId]);
    const endpoint = `/api/engagement/follows/${encodeURIComponent(artistId)}`;

    function publish(entry: Entry, state: FollowState) {
      entry.state = state;
      for (const notify of entry.listeners) notify();
    }

    async function request(entry: Entry, method: "GET" | "PUT" | "DELETE") {
      const read = method === "GET" ? new AbortController() : undefined;
      entry.read = read;
      publish(entry, read ? "loading" : "saving");
      try {
        const response = await fetch(endpoint, {
          method,
          signal: read?.signal,
          cache: "no-store",
        });
        if (response.status === 401) return publish(entry, "expired");
        if (!response.ok) throw new Error("Follow request failed");
        const { following } = await response.json();
        if (typeof following !== "boolean") throw new Error("Invalid follow state");
        publish(entry, following ? "following" : "available");
      } catch {
        if (!read?.signal.aborted) publish(entry, "error");
      } finally {
        if (!entry.listeners.size && entries.get(key) === entry) entries.delete(key);
      }
    }

    return {
      subscribe(notify: () => void) {
        const entry: Entry = entries.get(key) ?? {
          state: "loading",
          listeners: new Set(),
        };
        entry.listeners.add(notify);
        if (!entries.has(key)) {
          entries.set(key, entry);
          void request(entry, "GET");
        }
        return () => {
          entry.listeners.delete(notify);
          if (!entry.listeners.size && entry.state !== "saving") {
            entries.delete(key);
            entry.read?.abort();
          }
        };
      },
      snapshot: (): FollowState => entries.get(key)?.state ?? "loading",
      change() {
        const entry = entries.get(key);
        if (!entry || entry.state === "saving" || entry.state === "loading") return;
        // A dropped response can still mean the server committed. Read before retrying.
        return request(
          entry,
          entry.state === "following"
            ? "DELETE"
            : entry.state === "available"
              ? "PUT"
              : "GET",
        );
      },
    };
  };
}

export type VenueFollows = ReturnType<typeof createVenueFollows>;
