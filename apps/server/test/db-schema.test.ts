import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { is } from 'drizzle-orm';
import { SQLiteTable, getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/index.js';
import * as schema from '../src/db/schema.js';

const tables = Object.values(schema).filter((v) => is(v, SQLiteTable)) as SQLiteTable[];

function columnsOf(file: string, table: string): string[] {
  const db = new Database(file, { readonly: true });
  const cols = (db.prepare(`pragma table_info(${table})`).all() as { name: string }[]).map(
    (c) => c.name,
  );
  db.close();
  return cols;
}

describe('database schema', () => {
  it('a fresh database has every column of schema.ts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-schema-'));
    try {
      createDb(dir);
      const file = join(dir, 'panel.db');
      expect(tables.length).toBeGreaterThan(5);
      for (const t of tables) {
        const cfg = getTableConfig(t);
        const have = columnsOf(file, cfg.name);
        for (const c of cfg.columns) expect(have, `${cfg.name}.${c.name}`).toContain(c.name);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('новая база - сразу итоговой версии; повторный запуск ничего не ломает', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-ver-'));
    try {
      createDb(dir);
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 25: теги серверов попадают в справочник с разными цветами, повторы убраны', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s25-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('drop table tag');
      raw.exec(`insert into server (id, name, host, tags) values
        ('a', 'Alpha', '203.0.113.1', '["fi", " vpn  main ", "fi"]'),
        ('b', 'Beta', '203.0.113.2', '["vpn  main", "de"]'),
        ('c', 'Gamma', '203.0.113.3', 'не json')`);
      raw.pragma('user_version = 24');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(db.prepare('select name, color from tag order by rowid').all()).toEqual([
        { name: 'fi', color: 'sky' },
        { name: 'vpn main', color: 'orange' },
        { name: 'de', color: 'teal' },
      ]);
      expect(db.prepare('select id, tags from server order by id').all()).toEqual([
        { id: 'a', tags: '["fi","vpn main"]' },
        { id: 'b', tags: '["vpn main","de"]' },
        { id: 'c', tags: '[]' },
      ]);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 24: база версии 23 получает отметки Telegram у каскадов, каскады на месте', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s24-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('drop table vless_cascade');
      raw.exec(`create table vless_cascade (
  id text primary key, entry_server_id text not null,
  entry_inbound_id integer, entry_port integer, entry_remark text not null default '',
  exit_server_id text not null,
  exit_inbound_id integer not null, mode text not null default 'ru-direct',
  direct_list text not null default '[]', exit_list text not null default '[]',
  block_quic integer not null default 0, check_result text, error text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`);
      raw.exec(
        "insert into vless_cascade (id, entry_server_id, exit_server_id, exit_inbound_id) values ('k', 'e', 'x', 7)",
      );
      raw.pragma('user_version = 23');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(
        db
          .prepare(
            'select id, telegram, telegram_main, telegram_port, telegram_check from vless_cascade',
          )
          .get(),
      ).toEqual({
        id: 'k',
        telegram: 0,
        telegram_main: 0,
        telegram_port: null,
        telegram_check: null,
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 23: база версии 22 получает имя администратора, логин на месте', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s23-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec(`create table admin2 as select id, login, password_hash, totp_secret, totp_enabled,
        backup_codes_hash, created_at from admin`);
      raw.exec('drop table admin');
      raw.exec('alter table admin2 rename to admin');
      raw.exec(
        "insert into admin (id, login, password_hash, totp_enabled, backup_codes_hash, created_at) values ('a', 'boss', 'h', 0, '[]', 'x')",
      );
      raw.pragma('user_version = 22');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(db.prepare('select login, display_name from admin').get()).toEqual({
        login: 'boss',
        display_name: '',
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 32: база версии 31 получает доступ устройства и AWG только для роутеров', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s32-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('alter table server drop column awg_routers_only');
      raw.exec('alter table gclient_device drop column access');
      raw.exec("insert into server (id, name, host) values ('s', 'Alpha', '203.0.113.5')");
      raw.exec("insert into gclient (id, name, token, slug) values ('c', 'Иван', 't', 'ivan-1')");
      raw.exec(
        "insert into gclient_device (id, client_id, name, type) values ('d', 'c', 'телефон', 'ios')",
      );
      raw.pragma('user_version = 31');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(db.prepare('select name, awg_routers_only from server').get()).toEqual({
        name: 'Alpha',
        awg_routers_only: 0,
      });
      expect(db.prepare('select name, type, access from gclient_device').get()).toEqual({
        name: 'телефон',
        type: 'ios',
        access: null,
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 31: база версии 30 получает настройки автоматических копий, данные на месте', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s31-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('alter table server drop column backup_keep');
      raw.exec('alter table backup drop column auto');
      raw.exec("insert into server (id, name, host) values ('s', 'Alpha', '203.0.113.5')");
      raw.exec("insert into backup (id, server_id, size) values ('b', 's', 10)");
      raw.pragma('user_version = 30');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(db.prepare('select name, backup_keep from server').get()).toEqual({
        name: 'Alpha',
        backup_keep: 0,
      });
      expect(db.prepare('select id, size, auto from backup').get()).toEqual({
        id: 'b',
        size: 10,
        auto: 0,
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 30: база версии 29 получает приложение клиента, клиенты на месте', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s30-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('alter table gclient drop column apps');
      raw.exec("insert into gclient (id, name, token, slug) values ('c', 'Иван', 't', 'ivan-1')");
      raw.pragma('user_version = 29');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(db.prepare('select name, apps from gclient').get()).toEqual({
        name: 'Иван',
        apps: '{}',
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 27: база версии 26 получает таблицу состояния бота', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s27-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('drop table bot_state');
      raw.pragma('user_version = 26');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(columnsOf(join(dir, 'panel.db'), 'bot_state')).toContain('expires_at');
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 22: база версии 21 получает таблицу каскадов', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s22-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      raw.exec('drop table vless_cascade');
      raw.pragma('user_version = 21');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(columnsOf(join(dir, 'panel.db'), 'vless_cascade')).toContain('exit_inbound_id');
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('шаг 20: база версии 19 получает client_host, данные на месте', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-s20-'));
    try {
      createDb(dir);
      const raw = new Database(join(dir, 'panel.db'));
      // база как до шага: без столбца и с версией 19
      raw.exec("insert into server (id, name, host) values ('s', 's', '203.0.113.1')");
      raw.exec('alter table server drop column client_host');
      raw.pragma('user_version = 19');
      raw.close();
      createDb(dir);
      const db = new Database(join(dir, 'panel.db'), { readonly: true });
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      expect(db.prepare('select host, client_host from server').get()).toEqual({
        host: '203.0.113.1',
        client_host: null,
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('база старее итоговой версии не поднимается - понятная ошибка, данные не тронуты', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vps-old-'));
    try {
      const file = join(dir, 'panel.db');
      const old = new Database(file);
      old.exec('create table server (id text primary key, name text not null, host text not null)');
      old.pragma('user_version = 7');
      old.close();
      expect(() => createDb(dir)).toThrow(/версии 7 старее поддерживаемой \(19\)/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
