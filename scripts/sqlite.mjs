import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export function localDatabase(filename) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)');
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
  for (const { tag } of journal.entries) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (!sqlite.prepare('SELECT 1 FROM migrations WHERE name=?').get(tag)) {
        sqlite.exec(readFileSync(new URL('../drizzle/' + tag + '.sql', import.meta.url), 'utf8'));
        sqlite.prepare('INSERT INTO migrations VALUES(?)').run(tag);
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  class Statement {
    constructor(query, args = []) {
      this.query = query;
      this.args = args;
    }
    bind(...args) {
      return new Statement(this.query, args);
    }
    first() {
      return sqlite.prepare(this.query).get(...this.args);
    }
    all() {
      return {
        results: sqlite.prepare(this.query).all(...this.args)
      };
    }
    run() {
      return {
        meta: {
          changes: Number(sqlite.prepare(this.query).run(...this.args).changes)
        }
      };
    }
  }
  return {
    prepare: query => new Statement(query),
    batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement => /^SELECT\b/i.test(statement.query.trimStart()) ? statement.all() : statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    close() {
      sqlite.close();
    }
  };
}
