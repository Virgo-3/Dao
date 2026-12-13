import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

function branchName(name) {
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(name)) {
    throw new Error("Invalid branch name");
  }
  return name;
}

// Each commit holds a complete snapshot. Only branch pointers are updated.
export class History {
  #db;

  constructor(path, initial = { notes: {}, context: [], event: { type: "init" } }) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.#db = new DatabaseSync(path, { timeout: 5000 });
    try {
      this.#db.exec(`
        CREATE TABLE IF NOT EXISTS revisions (
          id TEXT PRIMARY KEY, parent TEXT REFERENCES revisions(id),
          branch TEXT NOT NULL, created TEXT NOT NULL, snapshot TEXT NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS branches (
          name TEXT PRIMARY KEY, head TEXT NOT NULL REFERENCES revisions(id)
        ) STRICT;
      `);
      this.#transaction(() => {
        if (!this.#db.prepare("SELECT 1 FROM branches WHERE name='main'").get()) {
          const root = this.#insert("main", null, initial);
          this.#db.prepare("INSERT INTO branches VALUES ('main', ?)").run(root);
        }
        // A custom --db must never mix notebook and campaign snapshots.
        const kind = (snapshot) => snapshot.world?.kind ?? (snapshot.world ? "paths" : "notebook");
        if (kind(this.head("main")) !== kind(initial)) {
          throw new Error("The notebook and each RPG require separate databases. Choose another --db file.");
        }
      });
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() { this.#db.close(); }

  #transaction(fn) {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #insert(branch, parent, snapshot) {
    const id = randomUUID();
    this.#db.prepare("INSERT INTO revisions VALUES (?, ?, ?, ?, ?)")
      .run(id, parent, branch, new Date().toISOString(), JSON.stringify(snapshot));
    return id;
  }

  branches() {
    return this.#db.prepare("SELECT name, head FROM branches ORDER BY name").all();
  }

  head(branch) {
    const row = this.#db.prepare("SELECT head FROM branches WHERE name=?").get(branchName(branch));
    if (!row) throw new Error(`Unknown branch: ${branch}`);
    return this.read(row.head);
  }

  read(id) {
    const row = this.#db.prepare("SELECT * FROM revisions WHERE id=?").get(id);
    if (!row) throw new Error("Unknown revision");
    const { snapshot, ...meta } = row;
    return { ...meta, ...JSON.parse(snapshot) };
  }

  *lineage(head) {
    for (let revision = head; revision; revision = revision.parent && this.read(revision.parent)) {
      yield revision;
    }
  }

  // Include turns that didn't add a journal record (such as conversations).
  // Read from old saves too, without copying every town into JavaScript.
  *events(head) {
    const rows = this.#db.prepare(`
      WITH RECURSIVE path(id, depth) AS (
        SELECT ?, 0 UNION ALL
        SELECT r.parent, p.depth + 1 FROM path p JOIN revisions r ON r.id = p.id
        WHERE r.parent IS NOT NULL
      )
      SELECT r.id, r.parent, p.depth,
        json_extract(r.snapshot, '$.world.tick') AS tick,
        json_extract(r.snapshot, '$.world.here') AS place,
        json_extract(r.snapshot, '$.world.hero.name') AS hero,
        json_extract(r.snapshot, '$.world.towns."' ||
          json_extract(r.snapshot, '$.world.here') || '".people') AS locals,
        json_extract(r.snapshot, '$.event') AS event
      FROM path p JOIN revisions r ON r.id = p.id ORDER BY p.depth
    `);
    for (const row of rows.iterate(head.id)) yield {
      ...row, event: JSON.parse(row.event), locals: JSON.parse(row.locals)?.map((p) => p.name.split(" ")[0]),
    };
  }

  // Follow parents, never branch names. Read just the matching journal entries
  // instead of deserializing a complete world for every year of history.
  records(head, { kind = "", search = "", limit = 10, withMoments = false } = {}) {
    return this.#db.prepare(`
      WITH RECURSIVE path(id, depth) AS (
        SELECT ?, 0 UNION ALL
        SELECT r.parent, p.depth + 1 FROM path p JOIN revisions r ON r.id = p.id
        WHERE r.parent IS NOT NULL
      )
      SELECT item.value AS entry, r.id, r.parent, p.depth,
        json_extract(r.snapshot, '$.world.tick') AS tick
      FROM path p JOIN revisions r ON r.id = p.id,
        json_each(r.snapshot, '$.event.records') item
      WHERE (? = '' OR json_extract(item.value, '$.kind') = ?)
        AND instr(lower(json_extract(item.value, '$.text')), lower(?)) > 0
      ORDER BY p.depth, item.key DESC LIMIT ?
    `).all(head.id, kind, kind, search, limit).map(({ entry, ...moment }) =>
      withMoments ? { ...moment, ...JSON.parse(entry) } : JSON.parse(entry));
  }

  ancestor(head, id) {
    for (const revision of this.lineage(head)) {
      if (revision.id === id) return revision;
    }
    throw new Error("Revision is outside this branch's history");
  }

  fork(name, source, at, expected) {
    const head = this.head(source);
    const id = at === undefined ? head.id : this.ancestor(head, at).id;
    const inserted = this.#db.prepare(`
      INSERT OR IGNORE INTO branches(name, head)
      SELECT ?, ? FROM branches WHERE name=? AND head=?
    `).run(branchName(name), id, source, expected ?? head.id);
    if (!inserted.changes && this.head(source).id !== (expected ?? head.id)) {
      throw new Error("That timeline has changed. Please choose the moment again.");
    }
    if (!inserted.changes) throw new Error("Branch already exists");
    return { name, head: id };
  }

  fastForward(branch, source) {
    return this.#transaction(() => {
      const target = this.head(branch);
      const tip = this.head(source);
      this.ancestor(tip, target.id);
      this.#db.prepare("UPDATE branches SET head=? WHERE name=?").run(tip.id, branch);
      return { name: branch, head: tip.id };
    });
  }

  // No database lock is held across an API call. Compare and advance atomically.
  commit(branch, expected, snapshot) {
    return this.#transaction(() => {
      const id = this.#insert(branch, expected, snapshot);
      const result = this.#db.prepare("UPDATE branches SET head=? WHERE name=? AND head=?")
        .run(id, branch, expected);
      if (!result.changes) throw new Error("Branch advanced during planning. Check the head and retry.");
      return this.read(id);
    });
  }
}
