BEGIN;
CREATE TEMP TABLE t AS SELECT h.*, row_number() OVER (ORDER BY "CreatedAtUtc", "Id") rn FROM "Habits" h WHERE "UserId" = :'u' AND "ParentHabitId" IS NULL AND "Schedule" = 1;
CREATE TEMP TABLE g AS SELECT * FROM "Habits" WHERE "UserId" = :'u' AND "Schedule" = 3 LIMIT 1;
CREATE TEMP TABLE r AS SELECT gen_random_uuid() id, n, 1 + (n - 1) % 7 rn FROM generate_series(1, 341 * :big) n;
CREATE FUNCTION pg_temp.clone(src "Habits", id uuid, parent uuid, title text, pos int) RETURNS "Habits" LANGUAGE sql AS $$
  SELECT jsonb_populate_record(src, jsonb_build_object('Id', id, 'ParentHabitId', parent, 'Title', title, 'Position', pos)) $$;
CREATE TEMP TABLE names AS SELECT * FROM (VALUES (1,'Beber água'),(2,'Tomar a vitamina'),(3,'Arrumar a mesa'),(4,'Correr no parque'),(5,'Ler dez páginas'),(6,'Cuidar da planta'),(7,'Dormir cedo')) v(rn, title);
INSERT INTO "Habits" SELECT (pg_temp.clone(h, r.id, NULL, names.title || ' ' || r.n, 20 + r.n)).* FROM r JOIN t USING (rn) JOIN names USING (rn) JOIN "Habits" h ON h."Id" = t."Id";
INSERT INTO "Habits" SELECT (pg_temp.clone(h, gen_random_uuid(), r.id, 'Parte ' || c || ' de ' || lower(names.title) || ' ' || r.n, c)).* FROM r JOIN t USING (rn) JOIN names USING (rn) JOIN "Habits" h ON h."Id" = t."Id" CROSS JOIN generate_series(1, 3) c;
INSERT INTO "Habits" SELECT (pg_temp.clone(h, gen_random_uuid(), NULL, 'Ideia ' || n || ' para a vitrine', 500 + n)).* FROM g JOIN "Habits" h ON h."Id" = g."Id" CROSS JOIN generate_series(1, 40 * :big) n;
INSERT INTO "Goals" ("Id","UserId","Title","Description","TargetValue","CurrentValue","Unit","Status","Deadline","Position","CreatedAtUtc","IsDeleted","UpdatedAtUtc","Type")
SELECT gen_random_uuid(), :'u', 'Meta de exemplo ' || n || ' com um título um pouco longo para quebrar', '', 100, (n * 7) % 100, 'km', 0, (current_date + 1 + n)::date, n + 10, now(), false, now(), 0 FROM generate_series(1, 38 * :big) n;
INSERT INTO "HabitGoals" ("GoalId","HabitId")
SELECT a."Id", b.id FROM (SELECT "Id", row_number() OVER (ORDER BY "Position") rn FROM "Goals" WHERE "UserId" = :'u' AND "Title" LIKE 'Meta de exemplo%') a JOIN r b ON b.n BETWEEN a.rn AND a.rn + 4;
INSERT INTO "Notifications" ("Id","UserId","Title","Body","Url","IsRead","CreatedAtUtc","UpdatedAtUtc","IsDeleted")
SELECT gen_random_uuid(), :'u', 'Aviso ' || n, 'Corpo do aviso número ' || n || ' com texto mais comprido para ocupar duas linhas na tela', '/progress', n % 3 = 0, now() - (n || ' minutes')::interval, now(), false FROM generate_series(1, 10 + 490 * :big) n;
INSERT INTO "Tags" ("Id","UserId","Name","Color","CreatedAtUtc","IsDeleted","UpdatedAtUtc")
SELECT gen_random_uuid(), :'u', 'etiqueta-' || n, (ARRAY['#ef4444','#f59e0b','#10b981','#3b82f6','#8b5cf6','#ec4899'])[1 + n % 6], now(), false, now() FROM generate_series(1, 3 + 77 * :big) n;
INSERT INTO "ChecklistTemplates" ("Id","UserId","Name","Items","CreatedAtUtc","UpdatedAtUtc","IsDeleted")
SELECT gen_random_uuid(), :'u', 'Modelo ' || c, (SELECT jsonb_agg('Passo ' || i || ' do modelo') FROM generate_series(1, 8) i), now(), now(), false FROM generate_series(1, 60 * :big) c;
INSERT INTO "HabitLogs" ("Id","HabitId","Date","Value","CreatedAtUtc","UpdatedAtUtc","IsDeleted","IsSlip","CompletionOrdinal","LoggedOnLocalDate","TakenAtUtc")
SELECT gen_random_uuid(), r.id, d::date, 1, now(), now(), false, false, 0, d::date, d FROM r CROSS JOIN generate_series(current_date - 730, current_date - 2, interval '1 day') d WHERE r.n <= 60 AND (extract(doy FROM d)::int + r.n) % 4 <> 0;
INSERT INTO "ConversationTurns" ("Id","UserId","TurnId","Role","CreatedAtUtc","Content","ToolCallsJson","ConversationId","TurnOrder","PreviewOutcomesJson","ToolResultsJson")
SELECT gen_random_uuid(), :'u', x.tid, v.role, now() - ((160 - x.n) * 2 || ' minutes')::interval + (CASE WHEN v.role = 'user' THEN 0 ELSE 1 END || ' seconds')::interval,
 CASE WHEN v.role = 'user' THEN 'Pergunta ' || x.n || ' sobre os meus hábitos de hoje' ELSE 'Resposta ' || x.n || ': você foi bem hoje. Continue assim e mantenha a sequência por mais alguns dias para criar o ritmo.' END,
 '[]', 'a1a1a1a1-0000-4000-8000-000000000001', x.n * 2 - (CASE WHEN v.role = 'user' THEN 1 ELSE 0 END), '[]', '[]'
FROM (SELECT n, gen_random_uuid() tid FROM generate_series(1, 5 + 145 * :big) n) x CROSS JOIN (VALUES ('user'), ('assistant')) v(role);
UPDATE "UserCacheVersions" SET "Version" = "Version" + 1 WHERE "Id" = :'u';
COMMIT;
