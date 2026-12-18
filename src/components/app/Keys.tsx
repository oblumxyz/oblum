"use client";

import { useRef, useState } from "react";
import { newMaster } from "@/lib/zk/backup";
import { nullifierHashOf } from "@/lib/zk/field";
import { open } from "@/lib/zk/notes";
import { useNotes } from "@/components/app/NotesProvider";
import { Field, Status, saveFile, useAction } from "@/components/app/ui";

const today = () => new Date().toISOString().slice(0, 10);

/* Making, opening and backing up the keys. No deposit is offered before the backup file was saved. */
export function KeysGate() {
  const n = useNotes();
  const [mode, setMode] = useState<"new" | "file">("new");
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [file, setFile] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);
  const { log, run, busy } = useAction();

  if (n.master && !n.saved)
    return (
      <div className="grid gap-5" data-testid="backup-step">
        <h2 className="ob-h3">Save your backup</h2>
        <p className="ob-body">This file and its password are the only way to your notes from another browser. Nobody, OBLUM included, can make a new one for you.</p>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            className="ob-pill main"
            data-testid="backup-save"
            onClick={() => {
              saveFile(`oblum-notes-${today()}.json`, n.sealed);
              n.markSaved();
            }}
          >
            Save the backup file
          </button>
        </div>
      </div>
    );
  if (n.sealed && !n.master)
    return (
      <form
        className="grid gap-5"
        data-testid="unlock-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await n.unlock(pass);
            return { line: "Unlocked" };
          });
        }}
      >
        <h2 className="ob-h3">Unlock your notes</h2>
        <Field label="Password">
          <input className="ob-field" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="unlock-pass" />
        </Field>
        <div className="flex flex-wrap gap-2.5">
          <button className="ob-pill main" disabled={busy || !pass} data-testid="unlock">
            Unlock
          </button>
          <button
            type="button"
            className="ob-pill"
            onClick={() => {
              if (window.confirm("Remove the keys from this browser? You need the backup file and its password to get them back.")) n.forget();
            }}
          >
            Remove from this browser
          </button>
        </div>
        <Status log={log} />
      </form>
    );
  const weak = pass.length < 10;
  return (
    <div className="grid gap-5" data-testid="keys-form">
      <h2 className="ob-h3">{mode === "new" ? "Make your keys" : "Open a backup"}</h2>
      <div className="ob-tabs max-w-[340px]" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "new"} onClick={() => setMode("new")}>
          New keys
        </button>
        <button type="button" role="tab" aria-selected={mode === "file"} onClick={() => setMode("file")} data-testid="tab-restore">
          Backup file
        </button>
      </div>
      {mode === "new" ? (
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await n.create(newMaster(), pass);
              return { line: "Keys made" };
            });
          }}
        >
          <p className="ob-body">One secret number, made here, from which every note is derived. It is stored in this browser encrypted with your password and never sent anywhere.</p>
          <Field label="Password" hint="At least 10 characters. It also opens the backup file.">
            <input className="ob-field" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="new-pass" />
          </Field>
          <Field label="Password again">
            <input className="ob-field" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} data-testid="new-pass2" />
          </Field>
          <button className="ob-pill main justify-self-start" disabled={busy || weak || pass !== again} data-testid="make-keys">
            Make the keys
          </button>
        </form>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await n.restore(file, pass);
              return { line: "Opened" };
            });
          }}
        >
          <p className="ob-body">Your notes are found again by reading the public events of the pools.</p>
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            data-testid="backup-file"
            aria-label="Backup file"
            onChange={async (e) => {
              try {
                setFile(JSON.parse((await e.target.files?.[0]?.text()) ?? ""));
              } catch {
                setFile("unreadable");
              }
            }}
          />
          <button type="button" className="ob-pill justify-self-start" onClick={() => input.current?.click()}>
            {file ? "File chosen" : "Choose the file"}
          </button>
          <Field label="Password of the file">
            <input className="ob-field" type="password" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="restore-pass" />
          </Field>
          <button className="ob-pill main justify-self-start" disabled={busy || !file || !pass} data-testid="restore">
            Open the backup
          </button>
        </form>
      )}
      <Status log={log} />
    </div>
  );
}

export function KeysPanel() {
  const n = useNotes();
  return (
    <div className="grid gap-6">
      <div>
        <h2 className="ob-h3">Keys</h2>
        <p className="ob-body mt-3">The backup covers every note you make later too, because all of them come from the same number. Orders you only started are remembered by this browser, not by the file.</p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button type="button" className="ob-pill" onClick={() => saveFile(`oblum-notes-${today()}.json`, n.sealed)}>
            Save the backup again
          </button>
          <button type="button" className="ob-pill" onClick={n.lock} data-testid="lock">
            Lock
          </button>
        </div>
      </div>
      <div className="border-t border-[var(--color-line)] pt-6">
        <h2 className="ob-h3">Viewing file</h2>
        <p className="ob-body mt-3">Shows somebody the notes you hold right now, for example an accountant. It can be checked against the chain on the Verify page and cannot spend anything. It covers today&apos;s notes only, and whoever has it can see when those notes are spent.</p>
        <button
          type="button"
          className="ob-pill mt-4"
          data-testid="view-file"
          disabled={open(n.notes).length === 0}
          onClick={() =>
            saveFile(`oblum-view-${today()}.json`, {
              kind: "oblum-view",
              v: 1,
              made: today(),
              notes: open(n.notes).map((x) => ({ asset: x.asset, value: x.value.toString(), label: x.label.toString(), precommitment: x.secrets.precommitment.toString(), nullifierHash: nullifierHashOf(x.secrets.nullifier).toString() })),
            })
          }
        >
          Save a viewing file
        </button>
      </div>
    </div>
  );
}
