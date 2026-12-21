'use server';

import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/features/admin/server/access';
import {
  hasCurrentAdminSession,
  type AdminSessionActor,
} from '@/features/admin/server/current-session';
import { hasAdminRole } from '@/lib/account-roles';
import { errorMetadata } from '@/lib/error-metadata';
import { db } from '@/server/db';
import { leadActivities, leads, user } from '@/server/db/schema';
import {
  EMPTY_LEAD,
  LEAD_FIELDS,
  leadSchema,
  leadRecord,
  parseLeadId,
  stageLabels,
  type LeadInput,
  type LeadValues,
} from '../model';
import { decodeLeadCsv, MAX_IMPORT_ROWS, readLeadCsv } from '../csv';

const IMPORT_BATCH_SIZE = 100;

export type LeadFormState = {
  attempt: number;
  values?: LeadValues;
  errors?: Partial<Record<keyof LeadInput, string>>;
  message?: string;
  saved?: boolean;
};
export type ImportState = {
  message?: string;
  errors?: string[];
  preview?: LeadInput[];
  imported?: number;
  skipped?: number;
};

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const accessChanged = 'Seu acesso mudou. Entre novamente para continuar.';
const invalidOwner = 'Escolha uma administradora ativa.';

async function validOwner(tx: Transaction, id: string): Promise<boolean> {
  if (!id) {
    return true;
  }

  const [owner] = await tx
    .select({ role: user.role, banned: user.banned })
    .from(user)
    .where(eq(user.id, id))
    .for('share');
  return Boolean(owner && !owner.banned && hasAdminRole(owner.role));
}

function adminActor(session: Awaited<ReturnType<typeof requireAdmin>>): AdminSessionActor {
  return { userId: session.user.id, sessionId: session.session.id };
}

/** A versão da edição sempre aumenta, mesmo com duas gravações no mesmo milissegundo. */
function nextRevision(previous: Date): Date {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

function reportWriteError(error: unknown): string {
  let current: unknown = error;
  for (let i = 0; i < 4 && current && typeof current === 'object'; i++) {
    if ('code' in current && current.code === '23505') {
      return 'Esse email ou WhatsApp já está cadastrado, inclusive nos arquivados. Busque o contato antes de continuar.';
    }

    current = 'cause' in current ? current.cause : undefined;
  }
  // Keep personal data and SQL parameters out of logs.
  console.error('[leads] Contact write failed.', errorMetadata(error));
  return 'Não foi possível salvar agora. Tente de novo.';
}

export async function saveLead(state: LeadFormState, form: FormData): Promise<LeadFormState> {
  const session = await requireAdmin('/leads');
  const values = { ...EMPTY_LEAD };
  for (const field of LEAD_FIELDS) {
    const value = form.get(field);
    if (typeof value === 'string') {
      values[field] = value;
    }
  }

  const attempt =
    Number.isSafeInteger(state?.attempt) &&
    state.attempt >= 0 &&
    state.attempt < Number.MAX_SAFE_INTEGER
      ? state.attempt + 1
      : 1;
  const parsed = leadSchema.safeParse(values);
  if (!parsed.success) {
    return {
      attempt,
      values,
      errors: Object.fromEntries(
        parsed.error.issues.map((issue) => [issue.path[0], issue.message]),
      ),
      message: 'Confira os campos indicados.',
    };
  }

  const idValue = form.get('id');
  const existingId = typeof idValue === 'string' && idValue.length > 0 ? idValue : undefined;
  const id = existingId ?? crypto.randomUUID();
  try {
    const result = await db.transaction(async (tx) => {
      if (!(await hasCurrentAdminSession(tx, adminActor(session)))) {
        return { message: accessChanged };
      }

      const { ownerId } = parsed.data;
      const ownerIsActive = await validOwner(tx, ownerId);
      if (!existingId) {
        if (!ownerIsActive) {
          return { errors: { ownerId: invalidOwner } };
        }

        await tx.insert(leads).values({ id, ...leadRecord(parsed.data) });
        await tx.insert(leadActivities).values({
          id: crypto.randomUUID(),
          leadId: id,
          actorId: session.user.id,
          kind: 'created',
          body: 'Contato cadastrado manualmente.',
        });
        return undefined;
      }

      const [before] = await tx.select().from(leads).where(eq(leads.id, id)).for('update').limit(1);
      if (!before || before.archivedAt) {
        return { message: 'Esse contato está arquivado ou não existe mais.' };
      }

      if (before.updatedAt.toISOString() !== form.get('version')) {
        return {
          message:
            'Esse contato mudou em outra tela. Recarregue a página para conferir os dados antes de salvar.',
        };
      }

      // Responsável que saiu da equipe continua no contato até alguém trocar: exigir "ativa" aqui
      // obrigava a admin a apagar o responsável só para salvar outra mudança.
      if (!ownerIsActive && before.ownerId !== ownerId) {
        return { errors: { ownerId: invalidOwner } };
      }

      const data = leadRecord(parsed.data);
      const changes = LEAD_FIELDS.filter((field) => {
        if (field === 'tags') {
          return (
            before.tags.length !== data.tags.length ||
            before.tags.some((tag, index) => tag !== data.tags[index])
          );
        }

        return before[field] !== data[field];
      });
      if (changes.length === 0) {
        return undefined;
      }
      const labels: Record<keyof LeadInput, string> = {
        name: 'nome',
        email: 'email',
        phone: 'WhatsApp',
        stage: 'etapa',
        product: 'produto de interesse',
        source: 'origem',
        ownerId: 'responsável',
        nextContact: 'próximo contato',
        tags: 'etiquetas',
        lostReason: 'motivo da perda',
      };
      const body =
        before.stage !== data.stage
          ? `Etapa: ${stageLabels[before.stage]} → ${stageLabels[data.stage]}. Dados atualizados: ${changes.map((field) => labels[field]).join(', ')}.`
          : `Dados atualizados: ${changes.map((field) => labels[field]).join(', ')}.`;
      await tx
        .update(leads)
        .set({ ...data, updatedAt: nextRevision(before.updatedAt) })
        .where(eq(leads.id, id));
      await tx.insert(leadActivities).values({
        id: crypto.randomUUID(),
        leadId: id,
        actorId: session.user.id,
        kind: 'updated',
        body,
      });
      return undefined;
    });
    if (result) {
      return { attempt, values, ...result };
    }
  } catch (error) {
    return { attempt, values, message: reportWriteError(error) };
  }
  revalidatePath('/leads');
  redirect(`/leads/${id}?salvo=sim`);
}

export async function addLeadNote(_state: { message?: string; saved?: boolean }, form: FormData) {
  const session = await requireAdmin('/leads');
  const id = String(form.get('id') ?? '');
  const note = String(form.get('note') ?? '').trim();
  if (!note || note.length > 3000) {
    return { message: 'Escreva uma anotação com até 3.000 caracteres.', saved: false };
  }

  try {
    const result = await db.transaction(async (tx) => {
      if (!(await hasCurrentAdminSession(tx, adminActor(session)))) {
        return 'access_changed';
      }

      const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for('update').limit(1);
      if (!lead || lead.archivedAt) {
        return false;
      }

      await tx.insert(leadActivities).values({
        id: crypto.randomUUID(),
        leadId: id,
        actorId: session.user.id,
        kind: 'note',
        body: note,
      });
      await tx
        .update(leads)
        .set({ updatedAt: nextRevision(lead.updatedAt) })
        .where(eq(leads.id, id));
      return true;
    });
    if (result === 'access_changed') {
      return { message: accessChanged, saved: false };
    }

    if (!result) {
      return { message: 'Restaure o contato antes de anotar.', saved: false };
    }
  } catch (error) {
    console.error('[leads] Could not save a contact note.', errorMetadata(error));
    return { message: 'Não foi possível salvar a anotação. Tente de novo.', saved: false };
  }
  revalidatePath(`/leads/${id}`);
  revalidatePath('/leads');
  return { message: 'Anotação salva.', saved: true };
}

export async function archiveLead(form: FormData) {
  const session = await requireAdmin('/leads');
  // O ID vira endereço do redirecionamento: só um contato válido e existente volta pra ficha dele.
  const id = parseLeadId(form.get('id'));
  if (!id) {
    redirect('/leads');
  }

  const restore = form.get('restore') === 'yes';
  const found = await db.transaction(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, adminActor(session)))) {
      return true;
    }

    const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for('update').limit(1);
    if (!lead) {
      return false;
    }

    if (Boolean(lead.archivedAt) === !restore) {
      return true;
    }

    await tx
      .update(leads)
      .set({ archivedAt: restore ? null : new Date(), updatedAt: nextRevision(lead.updatedAt) })
      .where(eq(leads.id, id));
    await tx.insert(leadActivities).values({
      id: crypto.randomUUID(),
      leadId: id,
      actorId: session.user.id,
      kind: restore ? 'restored' : 'archived',
      body: restore ? 'Contato restaurado.' : 'Contato arquivado.',
    });
    return true;
  });
  revalidatePath('/leads');
  redirect(found ? `/leads/${id}` : '/leads');
}

export async function importLeads(_state: ImportState, form: FormData): Promise<ImportState> {
  const session = await requireAdmin('/leads/importar');
  if (form.get('confirm') !== 'yes') {
    const file = form.get('file');
    if (
      !(file instanceof File) ||
      !file.size ||
      file.size > 2 * 1024 * 1024 ||
      !file.name.toLowerCase().endsWith('.csv')
    ) {
      return { message: 'Escolha um arquivo CSV de até 2 MB.' };
    }

    try {
      const parsed = readLeadCsv(decodeLeadCsv(new Uint8Array(await file.arrayBuffer())));
      if (parsed.errors.length) {
        return {
          message: 'Corrija a planilha e envie de novo. Nenhum contato foi importado.',
          errors: parsed.errors,
        };
      }

      return { preview: parsed.leads };
    } catch (error) {
      return {
        message: error instanceof Error ? error.message : 'Não foi possível ler o arquivo.',
      };
    }
  }
  const payload = form.get('payload');
  const ownerId = String(form.get('ownerId') ?? '');
  let inputs: LeadInput[];
  try {
    if (typeof payload !== 'string' || payload.length > 2 * 1024 * 1024) {
      return { message: 'A prévia não é válida. Envie o arquivo de novo.' };
    }

    const rows: unknown = JSON.parse(payload);
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX_IMPORT_ROWS) {
      return { message: 'A prévia não é válida. Envie o arquivo de novo.' };
    }

    inputs = rows.map((row: unknown) =>
      leadSchema.parse({ ...(row as Record<string, unknown>), ownerId }),
    );
  } catch {
    return { message: 'A prévia não é válida. Envie o arquivo de novo.' };
  }
  try {
    const imported = await db.transaction(async (tx) => {
      if (!(await hasCurrentAdminSession(tx, adminActor(session)))) {
        return 'access_changed';
      }

      if (!(await validOwner(tx, ownerId))) {
        return 'invalid_owner';
      }

      // Keep input order and let the unique indexes ignore duplicates and repeated submissions.
      let created = 0;
      for (let offset = 0; offset < inputs.length; offset += IMPORT_BATCH_SIZE) {
        const batch = inputs.slice(offset, offset + IMPORT_BATCH_SIZE);
        const inserted = await tx
          .insert(leads)
          .values(batch.map((input) => ({ id: crypto.randomUUID(), ...leadRecord(input) })))
          .onConflictDoNothing()
          .returning({ id: leads.id });
        if (inserted.length === 0) {
          continue;
        }

        await tx.insert(leadActivities).values(
          inserted.map(({ id }) => ({
            id: crypto.randomUUID(),
            leadId: id,
            actorId: session.user.id,
            kind: 'created' as const,
            body: 'Contato importado por planilha.',
          })),
        );
        created += inserted.length;
      }

      return created;
    });
    if (imported === 'access_changed' || imported === 'invalid_owner') {
      return {
        message: imported === 'access_changed' ? accessChanged : invalidOwner,
        preview: inputs,
      };
    }

    revalidatePath('/leads');
    return { imported, skipped: inputs.length - imported, message: 'Importação concluída.' };
  } catch (error) {
    return { preview: inputs, message: reportWriteError(error) };
  }
}
