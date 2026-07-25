import { useCallback, useState } from "react";

/**
 * Everything the browser needs to talk to the server.
 *
 * Tokens live in localStorage under a role prefix, so a teacher and a student
 * can be signed in on the same device without evicting each other. localStorage
 * is also the single source of truth for the current token, which is what keeps
 * the refresh-and-retry below free of stale-closure bugs.
 */

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const EMPTY = { accessToken: "", refreshToken: "", email: "" };

function readSession(role) {
  try {
    return {
      accessToken: localStorage.getItem(`${role}:access`) || "",
      refreshToken: localStorage.getItem(`${role}:refresh`) || "",
      email: localStorage.getItem(`${role}:email`) || "",
    };
  } catch {
    return EMPTY; // private browsing can make localStorage throw
  }
}

function writeSession(role, session) {
  try {
    for (const [name, key] of [["access", "accessToken"], ["refresh", "refreshToken"], ["email", "email"]]) {
      if (session[key]) localStorage.setItem(`${role}:${name}`, session[key]);
      else localStorage.removeItem(`${role}:${name}`);
    }
  } catch {
    /* nothing we can do; the session just won't survive a reload */
  }
}

const request = (path, { token, ...options } = {}) =>
  fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  });

/** Turns a response into parsed JSON, or throws an ApiError carrying the status. */
async function unwrap(response) {
  const text = await response.text();

  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text }; // a proxy or crash returned HTML
  }

  if (!response.ok) throw new ApiError(body?.message || `Request failed (${response.status})`, response.status);
  return body;
}

/**
 * Sign-in state plus an `api` function that attaches the access token.
 *
 * Access tokens last two hours. When one expires mid-session, `api` spends the
 * refresh token on a new one and replays the original request, so the user
 * never sees it happen.
 */
export function useSession(role) {
  const [session, setSession] = useState(() => readSession(role));

  const save = useCallback(
    (next) => {
      writeSession(role, next);
      setSession(next);
    },
    [role],
  );

  const signOut = useCallback(() => save(EMPTY), [save]);

  const signIn = useCallback(
    async (mode, email, password) => {
      const body = mode === "register" ? { email, password, role } : { email, password };
      const data = await unwrap(await request(`/auth/${mode}`, { method: "POST", body: JSON.stringify(body) }));

      if (data.user?.role !== role) throw new ApiError(`This portal is for ${role}s only`, 403);
      save({ accessToken: data.accessToken, refreshToken: data.refreshToken, email: data.user.email });
    },
    [role, save],
  );

  const api = useCallback(
    async (path, options = {}) => {
      const current = readSession(role);
      let response = await request(path, { ...options, token: current.accessToken });

      if (response.status === 401 && current.refreshToken) {
        const refreshed = await request("/auth/refresh", {
          method: "POST",
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        });

        if (!refreshed.ok) {
          signOut();
          throw new ApiError("Your session expired, please sign in again", 401);
        }

        const { accessToken } = await refreshed.json();
        save({ ...current, accessToken });
        response = await request(path, { ...options, token: accessToken });
      }

      return unwrap(response);
    },
    [role, save, signOut],
  );

  return { email: session.email, signedIn: Boolean(session.accessToken), signIn, signOut, api };
}
