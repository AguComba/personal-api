-- Etapa 6: la app queda solo con finanzas. Se retiran notas, tags, tareas y
-- vínculos.
--
-- Generada con drizzle-kit y editada a mano. drizzle-kit no conoce la tabla
-- virtual `note_fts` ni sus triggers, que nacieron en la custom 0002. Además,
-- el orden importa: primero los triggers y la FTS, después las tablas hijas
-- (`note_tag`) y por último las padres. Así, con `foreign_keys = ON`, el
-- DELETE implícito de cada DROP no tiene a nadie apuntándole.
DROP TRIGGER IF EXISTS `note_fts_insertar`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `note_fts_borrar`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `note_fts_actualizar`;--> statement-breakpoint
DROP TABLE IF EXISTS `note_fts`;--> statement-breakpoint
DROP TABLE `link`;--> statement-breakpoint
DROP TABLE `note_tag`;--> statement-breakpoint
DROP TABLE `tag`;--> statement-breakpoint
DROP TABLE `note`;--> statement-breakpoint
DROP TABLE `task`;
