import type { OverageNotice } from "../contract";

const KB = 1024;

/** "800 bytes", "12 GB", "1.5 MB". */
function formatBytes(bytes: number): string {
  const units = ["KB", "MB", "GB", "TB"];
  if (bytes < KB) {
    return `${bytes} bytes`;
  }
  let value = bytes / KB;
  let unit = 0;
  while (value >= KB && unit < units.length - 1) {
    value /= KB;
    unit += 1;
  }
  return `${Number(value.toFixed(1))} ${units[unit]}`;
}

/** A day as File owners in Uruguay read it: "5 de enero de 2027". */
function formatDay(date: Date): string {
  return new Intl.DateTimeFormat("es-UY", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Montevideo",
  }).format(date);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const TRASH_NOTICE_DAYS = { trash_in_30_days: 30, trash_in_7_days: 7, trash_in_1_day: 1 } as const;

/**
 * The email a File owner's Billing managers (or the user, for user-owned
 * Files) get about a Storage overage. User-visible: Spanish, with voseo.
 */
export function overageNoticeEmail(
  notice: OverageNotice,
  context: { ownerName: string; appUrl: string },
): { subject: string; html: string } {
  const { overage } = notice;
  const name = context.ownerName;
  const usage = `${formatBytes(notice.usedBytes)} de ${formatBytes(notice.quotaBytes)}`;
  const readOnlyDay = formatDay(overage.readOnlyAt);
  const trashDay = formatDay(overage.trashAt);
  const action =
    "Liberá espacio vaciando la papelera o mejorá tu plan: la restricción se levanta en cuanto vuelvas a estar dentro del límite.";

  let subject: string;
  let paragraphs: string[];
  switch (notice.kind) {
    case "started": {
      subject = `${name} superó su límite de almacenamiento`;
      const grace =
        overage.readOnlyAt.getTime() > overage.startedAt.getTime()
          ? `Hasta el ${readOnlyDay} podés seguir usando los archivos como siempre. Desde ese día quedan en solo lectura y los archivos públicos dejan de mostrarse.`
          : "Ya usaste el período de gracia de los últimos 12 meses, así que los archivos ya son de solo lectura y los archivos públicos dejan de mostrarse.";
      paragraphs = [
        `${name} usa ${usage} de almacenamiento, más de lo que permite su plan. Las subidas quedan pausadas.`,
        grace,
        action,
      ];
      break;
    }
    case "grace_ending": {
      subject = `Los archivos de ${name} pasan a solo lectura el ${readOnlyDay}`;
      paragraphs = [
        `${name} sigue usando ${usage} de almacenamiento.`,
        `El ${readOnlyDay} los archivos quedan en solo lectura y los archivos públicos dejan de mostrarse. Vas a poder verlos, descargarlos y borrarlos.`,
        action,
      ];
      break;
    }
    default: {
      const days = TRASH_NOTICE_DAYS[notice.kind];
      const when = days === 1 ? "Mañana" : `En ${days} días`;
      subject = `${when} vamos a mover archivos de ${name} a la papelera`;
      paragraphs = [
        `${name} sigue usando ${usage} de almacenamiento.`,
        `El ${trashDay} vamos a mover a la papelera los archivos más nuevos, hasta volver al límite. Vas a poder restaurarlos durante 30 días si hay lugar para ellos.`,
        action,
      ];
    }
  }

  const html = [
    ...paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`),
    `<p><a href="${escapeHtml(context.appUrl)}">Abrir ${escapeHtml(context.appUrl)}</a></p>`,
  ].join("\n");
  return { subject, html };
}
