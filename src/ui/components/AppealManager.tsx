import { useEffect, useState } from "react";
import Button from "@atlaskit/button/new";
import SectionMessage from "@atlaskit/section-message";
import Textfield from "@atlaskit/textfield";
import TextArea from "@atlaskit/textarea";
import { formatDay } from "../../engine/calendar/workingDays";
import type {
  IndependenceResult,
  Involvement,
} from "../../engine/independence";
import type { Party } from "../../engine/types";
import { call } from "../bridge";
import styles from "./AppealManager.module.css";

interface Props {
  officer: Party | null;
  check: IndependenceResult | null | undefined;
  playMode: boolean;
  viewer: string | null;
  overridden: boolean;
  exception?: { reason: string; actor: string; at: string } | null;
  /** The panel's headline already says the appeal manager was involved; show only the evidence. */
  quiet?: boolean;
  onChoose: (person: { accountId: string; label: string }) => Promise<void>;
  onOverride: (reason: string) => Promise<void>;
}

const source: Record<Involvement["source"], string> = {
  case: "case record",
  replay: "case record",
  jira: "Jira",
  confluence: "Confluence",
  team: "teams",
  field: "case field",
  hris: "HR system",
};

/** Who will hear an appeal, and whether they were involved before. */
export function AppealManager({
  officer,
  check,
  viewer,
  overridden,
  exception = null,
  quiet = false,
  onChoose,
  onOverride,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<
    { accountId: string; displayName: string }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showOverride, setShowOverride] = useState(false);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      call<{ accountId: string; displayName: string }[]>("searchUsers", {
        query,
      })
        .then(setResults)
        .catch(() => setResults([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const choose = async (accountId: string, label: string) => {
    setBusy(true);
    setResults([]);
    setQuery("");
    setError(null);
    try {
      await onChoose({ accountId, label });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "That person could not be chosen. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const name = officer
    ? officer.accountId && officer.accountId === viewer
      ? "You"
      : officer.label
    : "";
  const failing = check?.verdict === "not_independent";

  return (
    <div className={styles.wrap}>
      {error && !showOverride ? (
        <p className={styles.hint} role="alert">
          {error}
        </p>
      ) : null}
      {officer && check ? (
        failing && quiet ? (
          // the panel's headline already gives one reason; list them here only when there are more
          check.reasons.length < 2 ? null : (
            <div className={styles.quietBox}>
              <span className={styles.quietTitle}>
                Why {name === "You" ? "you" : name} shouldn't hear it
              </span>
              <ul className={styles.evidence}>
                {check.reasons.map((r, i) => (
                  <li key={i}>
                    {capitalise(r.what)}
                    <span className={styles.when}>
                      {r.on ? `, ${formatDay(r.on)}` : ""} ({source[r.source]})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : failing ? (
          <SectionMessage
            appearance="error"
            title={`${name} ${name === "You" ? "shouldn't" : "shouldn't"} hear the appeal`}
          >
            <p>
              {name === "You" ? "You were" : `${name} was`} involved earlier in
              this case. The appeal should go to someone who hasn't been.
            </p>
            <ul className={styles.evidence}>
              {check.reasons.map((r, i) => (
                <li key={i}>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {capitalise(r.what)}
                    </a>
                  ) : (
                    capitalise(r.what)
                  )}
                  <span className={styles.when}>
                    {r.on ? `, ${formatDay(r.on)}` : ""} ({source[r.source]})
                  </span>
                </li>
              ))}
            </ul>
          </SectionMessage>
        ) : (
          <SectionMessage
            appearance="success"
            title={`${name} can hear the appeal`}
          >
            <p>No earlier involvement found in the case record or in Jira.</p>
            {check.cautions.length ? (
              <p>
                Worth knowing: {check.cautions.map((c) => c.what).join("; ")}.
              </p>
            ) : null}
          </SectionMessage>
        )
      ) : null}

      {failing && overridden && exception ? (
        <SectionMessage appearance="warning" title="Kept as an exception">
          <p>
            Recorded by a project administrator on {formatDay(exception.at)}: “
            {exception.reason}”
          </p>
        </SectionMessage>
      ) : null}
      {failing && !overridden ? (
        showOverride ? (
          <form
            className={styles.override}
            onSubmit={async (e) => {
              e.preventDefault();
              if (reason.trim().length < 40)
                return setError(
                  "Write at least 40 characters so the record explains it.",
                );
              if (busy) return;
              setError(null);
              setBusy(true);
              try {
                await onOverride(reason.trim());
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "The exception could not be recorded. Try again.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <label htmlFor="override-reason">
              Why can't anyone else hear it? Only a project administrator can
              record this, and it stays on the case record.
            </label>
            <TextArea
              id="override-reason"
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
              minimumRows={3}
            />
            {error ? (
              <p className={styles.hint} role="alert">
                {error}
              </p>
            ) : (
              <p className={styles.hint}>
                {reason.trim().length} of at least 40 characters
              </p>
            )}
            <div>
              <Button type="submit" isLoading={busy}>
                Keep this appeal manager
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button appearance="subtle" onClick={() => setShowOverride(true)}>
              No one else can hear it?
            </Button>
          </div>
        )
      ) : null}

      <div className={styles.picker}>
        <div className={styles.search}>
          <label htmlFor="appeal-search">
            {officer ? "Choose someone else" : "Appeal manager"}
          </label>
          <Textfield
            id="appeal-search"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder="Search by name"
          />
        </div>
        {viewer && officer?.accountId !== viewer ? (
          <Button isLoading={busy} onClick={() => choose(viewer, "You")}>
            Choose myself
          </Button>
        ) : null}
      </div>
      {results.length ? (
        <ul className={styles.results} aria-label="People">
          {results.map((u) => (
            <li key={u.accountId}>
              <button
                type="button"
                onClick={() => choose(u.accountId, u.displayName)}
              >
                {u.displayName}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
