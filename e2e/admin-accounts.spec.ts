import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { brasiliaDate } from '@/features/support/support-hours';
import { expectNoA11yViolations, signIn } from './support/auth';
import { closeDatabase, database, PASSWORD, studentEmail } from './support/students';

test.afterAll(closeDatabase);

for (const mobile of [false, true]) {
  for (const dark of [false, true]) {
    const title = `staff visit on ${mobile ? 'mobile' : 'desktop'} in ${dark ? 'dark' : 'light'} mode`;
    test(title, async ({ browser }) => {
      test.setTimeout(90_000);
      const suffix = randomUUID();
      const admin = await createAccount(`staff-visit-admin-${suffix}`, true);
      const target = await createAccount(`staff-visit-student-${suffix}`);
      const context = await browser.newContext({
        javaScriptEnabled: !mobile || dark,
        colorScheme: dark ? 'dark' : 'light',
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      });
      try {
        const page = await context.newPage();
        await signIn(page, admin.email, PASSWORD, `/admin/contas/${target.id}`);
        await page.locator('summary').filter({ hasText: 'Entrar como aluna' }).click();
        const enter = page.getByRole('button', { name: 'Entrar', exact: true });
        if (mobile && !dark) {
          await enter.press('Enter');
        } else {
          await enter.click();
        }

        const banner = page.getByRole('complementary', { name: 'Acesso à conta da aluna' });
        await expect(banner).toContainText(`Ana staff-visit-student-${suffix}`);
        const { rows } = await database().query(
          'select kind from support_impersonation_log where staff_id = $1 and student_id = $2',
          [admin.id, target.id],
        );
        expect(rows).toEqual([{ kind: 'started' }]);
        await banner.getByRole('button', { name: 'Voltar ao painel' }).click();
        await expect(page).toHaveURL(/\/admin\/suporte\/configuracoes/);
        await page.goto(`/admin/contas/${target.id}`);
        await expect(page.getByRole('heading', { name: 'Resumo', exact: true })).toBeVisible();
        const ended = await database().query(
          "select kind from support_impersonation_log where staff_id = $1 and student_id = $2 and kind = 'ended'",
          [admin.id, target.id],
        );
        expect(ended.rows).toEqual([{ kind: 'ended' }]);
      } finally {
        await context.close();
      }
    });
  }
}

async function createAccount(kind: string, admin = false) {
  const email = studentEmail(kind);
  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: `Ana ${kind}`,
      role: admin ? 'admin' : 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  return { id: user.id, email };
}

test('the online overview shows six accounts and the full view shows all seven', async ({
  page,
}) => {
  const suffix = randomUUID();
  const admin = await createAccount(`online-overview-admin-${suffix}`, true);
  const ids: string[] = [];
  const offer = `overview-${suffix}`;
  try {
    for (let index = 0; index < 7; index += 1) {
      const id = randomUUID();
      ids.push(id);
      await database().query('insert into "user" (id, name, email) values ($1, $2, $3)', [
        id,
        `Online fixture ${index}`,
        `${id}@example.invalid`,
      ]);
      await database().query(
        `insert into user_presence (user_id, path, last_seen_at)
         values ($1, '/perfil', (statement_timestamp() at time zone 'UTC') - $2::int * interval '1 second')`,
        [id, index + 1],
      );
    }

    await database().query(
      "insert into hotmart_product_mappings (product_ucode, access) values ($1, 'sll'), ($1, 'loja-pronta')",
      [offer],
    );
    await database().query(
      "insert into student_products (user_id, product) values ($1, 'sll'), ($1, 'loja-pronta')",
      [ids[0]],
    );
    await database().query(
      `insert into hotmart_purchases
       (transaction, buyer_email, product_ucode, user_id, active, purchased_at, expires_at, last_event_at)
       values ($1, $3, $4, $5, true, now() - interval '1 day', now() + interval '1 day', now()),
              ($2, $3, $4, $5, true, now() - interval '2 days', now() - interval '1 day', now())`,
      [`current-${suffix}`, `expired-${suffix}`, `${ids[0]}@example.invalid`, offer, ids[0]],
    );

    await signIn(page, admin.email, PASSWORD, '/admin');
    for (const mobile of [false, true]) {
      await page.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      );
      for (const theme of ['light', 'dark']) {
        await page.goto('/admin');
        await page.evaluate((value) => localStorage.setItem('theme', value), theme);
        await page.reload();
        const preview = page.getByRole('region', { name: 'Online agora (7)' });
        await expect(preview.getByRole('link', { name: /Online fixture/ })).toHaveCount(6);
        await expect(preview.getByText('Online fixture 6')).toHaveCount(0);
        await expect(
          page.getByRole('link', { name: '1 Compras ativas', exact: true }),
        ).toBeVisible();
      }
    }

    await page.getByRole('link', { name: 'Ver quem está online', exact: true }).click();
    await expect(page.getByRole('heading', { name: '7 pessoas online' })).toBeVisible();
    await expect(
      page.getByText('Online fixture 6', { exact: true }).filter({ visible: true }),
    ).toBeVisible();
  } finally {
    await database().query('delete from hotmart_purchases where product_ucode = $1', [offer]);
    await database().query('delete from hotmart_product_mappings where product_ucode = $1', [
      offer,
    ]);
    await database().query('delete from "user" where id = any($1::text[])', [[admin.id, ...ids]]);
  }
});

test('returning from a visit after administrator access changes signs out the browser', async ({
  page,
}) => {
  const suffix = randomUUID();
  const admin = await createAccount(`revoked-visit-admin-${suffix}`, true);
  const target = await createAccount(`revoked-visit-student-${suffix}`);
  await signIn(page, admin.email, PASSWORD, `/admin/contas/${target.id}`);
  await page.locator('summary').filter({ hasText: 'Entrar como aluna' }).click();
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  const banner = page.getByRole('complementary', { name: 'Acesso à conta da aluna' });
  await expect(banner).toBeVisible();
  await database().query('update "user" set role = $2 where id = $1', [admin.id, 'user']);

  await banner.getByRole('button', { name: 'Voltar ao painel' }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  const response = await page.request.get('/api/auth/get-session');
  expect(await response.json()).toBeNull();
  const ended = await database().query(
    "select action from support_impersonation_log where staff_id = $1 and student_id = $2 and kind = 'ended'",
    [admin.id, target.id],
  );
  expect(ended.rows).toEqual([{ action: 'saída sem devolver a sessão' }]);
});

for (const mobile of [false, true]) {
  for (const dark of [false, true]) {
    const kind = `admin-view-${mobile}-${dark}`;
    test(`contas: ${mobile ? 'celular' : 'computador'}, tema ${dark ? 'escuro' : 'claro'}`, async ({
      page,
    }) => {
      const account = await createAccount(kind, true);
      await page.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      );
      await page.addInitScript(
        (useDark) => localStorage.setItem('theme', useDark ? 'dark' : 'light'),
        dark,
      );
      await signIn(page, account.email, PASSWORD, '/admin/contas');
      await expect(page).toHaveURL(/\/admin\/contas$/);
      await page.getByLabel('Buscar por nome ou email').fill(account.email);
      await page.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(page.getByRole('heading', { name: '1 encontrada' })).toBeVisible();
      const results = page.getByRole('region', { name: '1 encontrada' });
      await expect(
        results.getByText('Ativa', { exact: true }).filter({ visible: true }),
      ).toBeVisible();
      await expect(results.getByText('Sem produtos').filter({ visible: true })).toBeVisible();
      await expect(results.locator('time:visible')).toHaveAttribute('datetime', /T/);
      await expect(results.getByRole('table')).toHaveCount(mobile ? 0 : 1);
      await page.goto(
        `/admin/contas?q=${encodeURIComponent(account.email)}&q=ignored&pagina=999999`,
      );
      await expect(page.getByRole('heading', { name: '1 encontrada' })).toBeVisible();
      await expect(page.getByLabel('Buscar por nome ou email')).toHaveValue(account.email);
      await expectNoA11yViolations(page);
      await page.getByRole('link', { name: new RegExp(`Ana ${kind}`) }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/contas/${account.id}$`));
      await expect(page.getByRole('button', { name: 'Bloquear conta', exact: true })).toHaveCount(
        0,
      );
      await expectNoA11yViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: `.data/admin-account-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
      // A proteção precisa valer também quando o formulário é enviado diretamente.
      const role = page.getByRole('combobox', { name: 'Função', exact: true });
      await role.click();
      await expect(
        page.getByRole('option', { name: 'Admin (acessa este painel)' }),
      ).toHaveAttribute('data-state', 'checked');
      await page.getByRole('option', { name: 'Aluna', exact: true }).hover();
      // A página inteira já foi conferida. Aberta, a lista do Radix retira o fundo da árvore
      // acessível; aqui a varredura cobre a lista, e abaixo o teclado e a volta do foco.
      const popupA11y = await new AxeBuilder({ page }).include('[role="listbox"]').analyze();
      expect(popupA11y.violations.map((violation) => violation.id)).toEqual([]);
      await page.screenshot({
        path: `.data/admin-select-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
      });
      await page.keyboard.press('Escape');
      await expect(role).toBeFocused();
      await role.press('ArrowDown');
      await expect(page.getByRole('option', { name: 'Admin (acessa este painel)' })).toBeFocused();
      await page.keyboard.press('Home');
      await expect(page.getByRole('option', { name: 'Aluna', exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(role).toHaveText('Aluna');
      await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await expect(
        page.getByText('Você não pode tirar a sua própria função de admin.'),
      ).toBeVisible();
    });
  }
}

test('contas: busca e paginação sem JavaScript', async ({ browser }) => {
  const admin = await createAccount('admin-pagination', true);
  const prefix = `page-${randomUUID()}`;
  const context = await browser.newContext({ javaScriptEnabled: false });

  try {
    await database().query(
      `insert into "user" (id, name, email, created_at)
      select $1 || '-' || item, 'Conta ' || item, $1 || '-' || item || '@example.invalid',
        now() - item * interval '1 second'
      from generate_series(1, 51) as item`,
      [prefix],
    );
    const page = await context.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, admin.email, PASSWORD, '/admin/contas');

    const search = page.getByRole('searchbox', { name: 'Buscar por nome ou email' });
    await search.fill(prefix);
    await search.press('Enter');
    await expect(page.getByRole('heading', { name: '51 encontradas' })).toBeVisible();

    const pagination = page.getByRole('navigation', { name: 'Páginas' });
    await expect(pagination).toContainText('Página 1 de 2');
    await pagination.getByRole('link', { name: 'Próxima' }).click();
    await expect(page).toHaveURL(`/admin/contas?q=${prefix}&pagina=2`);
    await expect(pagination).toContainText('Página 2 de 2');
    await expect(page.getByRole('link', { name: /Conta 51/ })).toBeVisible();

    await page.goto(`/admin/contas?q=${prefix}&pagina=999`);
    await expect(page).toHaveURL(`/admin/contas?q=${prefix}&pagina=2`);
    await pagination.getByRole('link', { name: 'Anterior' }).click();
    await expect(pagination).toContainText('Página 1 de 2');

    await search.fill('zz-unmatched-account');
    await search.press('Enter');
    await expect(
      page.getByText('Nenhuma conta encontrada. Tente outro nome ou email.'),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Limpar busca' }).click();
    await expect(search).toHaveValue('');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } finally {
    await context.close();
    await database().query('delete from "user" where id = $1 or id like $2', [
      admin.id,
      `${prefix}-%`,
    ]);
  }
});

test('editar, liberar produto, desconectar e bloquear uma conta tem efeito real', async ({
  page,
  browser,
}) => {
  const admin = await createAccount('admin-actions', true);
  const target = await createAccount('account-actions');
  const studentContext = await browser.newContext();
  try {
    const studentPage = await studentContext.newPage();
    await signIn(studentPage, target.email, PASSWORD, '/perfil');
    await expect(studentPage).toHaveURL(/\/perfil$/);
    expect((await studentPage.goto('/admin/contas'))?.status()).toBe(404);
    await signIn(page, admin.email, PASSWORD, `/admin/contas/${target.id}`);
    await expect(page.getByRole('heading', { name: 'Resumo', exact: true })).toBeVisible();
    await page.getByLabel('Nome completo').fill('Maria Conta');
    await page.getByLabel('Apelido (opcional)').fill('Mari');
    await page.getByLabel('Email', { exact: true }).fill(admin.email);
    await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect(page.getByText('Esse email já é de outra conta.')).toBeVisible();
    const email = studentEmail('account-edited');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Maria Conta', exact: true })).toBeVisible();
    await expect(page.getByLabel('Email da aluna')).toHaveValue(email);
    await page.getByLabel('Motivo da alteração').fill('Teste da liberação manual');
    await page.getByLabel('Data da compra ou do vencimento').fill(brasiliaDate(new Date()));
    await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Resumo', exact: true })).toContainText('SLL');
    await page.getByRole('button', { name: 'Sair de todos os aparelhos' }).click();
    await expect(
      page.getByText('Sessões encerradas. A pessoa vai precisar entrar de novo.'),
    ).toBeVisible();
    await studentPage.goto('/perfil');
    await expect(studentPage).toHaveURL(/\/entrar\?/);
    await page.getByLabel('Motivo do bloqueio').fill('Bloqueio para verificar o acesso');
    await page.getByRole('button', { name: 'Bloquear conta', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Resumo', exact: true })).toContainText(
      'Bloqueada',
    );
    await signIn(studentPage, email, PASSWORD);
    await expect(
      studentPage.getByText(/conta.*desativada|acesso.*desativado/i).first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Desbloquear conta', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Resumo', exact: true })).toContainText('Ativa');
    await page.getByRole('combobox', { name: 'Senha no próximo acesso' }).click();
    await page.getByRole('option', { name: 'Precisa criar uma senha nova' }).click();
    await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect(page.getByText('Alterações salvas.', { exact: true })).toBeVisible();
    await signIn(studentPage, email, PASSWORD);
    await expect(studentPage).toHaveURL(/\/primeiro-acesso/);
    const { rows } = await database().query(
      'select role, preferred_name from "user" where id = $1',
      [target.id],
    );
    expect(rows[0]).toEqual({ role: null, preferred_name: 'Mari' });
  } finally {
    await studentContext.close();
  }
});

test('o formulário da conta salva sem JavaScript', async ({ browser }) => {
  const admin = await createAccount('admin-nojs', true);
  const target = await createAccount('account-nojs');
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await signIn(page, admin.email, PASSWORD, `/admin/contas/${target.id}`);
    await expect(page.getByRole('heading', { name: 'Dados da conta', exact: true })).toBeVisible();
    await page.getByLabel('Nome completo').fill('Conta sem JavaScript');
    await page.getByLabel('Senha no próximo acesso').selectOption('yes');
    await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Conta sem JavaScript', exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel('Senha no próximo acesso')).toHaveValue('yes');
  } finally {
    await context.close();
  }
});

for (const mobile of [false, true]) {
  for (const dark of [false, true]) {
    test(`temporary password: ${mobile ? 'mobile' : 'desktop'}, ${dark ? 'dark' : 'light'}`, async ({
      page,
    }) => {
      const admin = await createAccount(`admin-recovery-${mobile}-${dark}`, true);
      const target = await createAccount(`student-recovery-${mobile}-${dark}`);
      await page.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      );
      await page.addInitScript(
        (useDark) => localStorage.setItem('theme', useDark ? 'dark' : 'light'),
        dark,
      );
      await signIn(page, admin.email, PASSWORD, `/admin/contas/${target.id}`);
      const form = page.getByRole('form', { name: 'Gerar senha temporária' });
      await form.getByText('Gerar senha temporária', { exact: true }).press('Enter');
      await form.getByRole('button', { name: 'Confirmar e gerar senha' }).click();
      await expect(form.getByText('Senha temporária gerada.')).toBeVisible();
      await expect(form.locator('code')).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Senha no próximo acesso' })).toHaveText(
        'Precisa criar uma senha nova',
      );
      await expectNoA11yViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
}

test('temporary password restores access without email or JavaScript', async ({ browser }) => {
  const admin = await createAccount('admin-recovery-nojs', true);
  const target = await createAccount('student-recovery-nojs');
  const adminContext = await browser.newContext({ javaScriptEnabled: false });
  const studentContext = await browser.newContext();
  try {
    const adminPage = await adminContext.newPage();
    const studentPage = await studentContext.newPage();
    const targetPath = `/admin/contas/${target.id}`;
    await signIn(studentPage, target.email, PASSWORD, '/perfil');
    await signIn(adminPage, admin.email, PASSWORD, targetPath);
    const form = adminPage.getByRole('form', { name: 'Gerar senha temporária' });
    await form.getByText('Gerar senha temporária', { exact: true }).click();
    await form.getByRole('button', { name: 'Confirmar e gerar senha' }).click();
    const password = await form.locator('code').innerText();
    expect(password).toMatch(/^[a-f0-9]{24}$/);

    await adminPage.goto(targetPath);
    await expect(form.locator('code')).toHaveCount(0);
    await expect(adminPage.getByLabel('Senha no próximo acesso')).toHaveValue('yes');
    await studentPage.goto('/perfil');
    await expect(studentPage).toHaveURL(/\/entrar\?/);
    await signIn(studentPage, target.email, PASSWORD, '/perfil');
    await expect(studentPage).toHaveURL(/\/entrar\?/);
    await signIn(studentPage, target.email, password, '/perfil');
    await expect(studentPage).toHaveURL(/\/primeiro-acesso/);
    const newPassword = 'My new personal password!';
    await studentPage.getByLabel('Senha nova').fill(newPassword);
    await studentPage.getByRole('button', { name: 'Salvar e entrar' }).click();
    await expect(studentPage).toHaveURL(/\/perfil$/);
    await studentContext.clearCookies();
    await signIn(studentPage, target.email, password, '/perfil');
    await expect(studentPage).toHaveURL(/\/entrar\?/);
    await signIn(studentPage, target.email, newPassword, '/perfil');
    await expect(studentPage).toHaveURL(/\/perfil$/);
  } finally {
    await adminContext.close();
    await studentContext.close();
  }
});

for (const mobile of [false, true]) {
  for (const dark of [false, true]) {
    test(`confirmação de arquivo: ${mobile ? 'celular' : 'computador'}, ${dark ? 'escuro' : 'claro'}`, async ({
      page,
    }) => {
      const admin = await createAccount(`admin-dialog-${mobile}-${dark}`, true);
      const id = randomUUID();
      const title = `Curso para conferir arquivo ${id}`;
      await database().query(
        "insert into learning_tracks (id, kind, slug, title, status) values ($1, 'complementary_course', $2, $3, 'draft')",
        [id, `admin-dialog-${id}`, title],
      );
      try {
        await page.setViewportSize(
          mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        );
        await page.addInitScript(
          (useDark) => localStorage.setItem('theme', useDark ? 'dark' : 'light'),
          dark,
        );
        await signIn(page, admin.email, PASSWORD, '/admin?area=courses');
        await page.getByLabel(`Mais opções para ${title}`).click();
        const archive = page.getByRole('button', { name: `Arquivar ${title}`, exact: true });
        await archive.click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toHaveAccessibleName(`Arquivar “${title}”?`);
        await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
        await expectNoA11yViolations(page);
        expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `.data/admin-confirmation-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
        });
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: 'Arquivar', exact: true })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(archive).toBeFocused();
        const before = await database().query(
          'select archived_at from learning_tracks where id=$1',
          [id],
        );
        expect(before.rows[0].archived_at).toBeNull();
        await archive.click();
        await dialog.getByRole('button', { name: 'Arquivar', exact: true }).click();
        await expect(archive).toHaveCount(0);
        const after = await database().query(
          'select archived_at from learning_tracks where id=$1',
          [id],
        );
        expect(after.rows[0].archived_at).not.toBeNull();
      } finally {
        await database().query('delete from learning_tracks where id=$1', [id]);
      }
    });
  }
}

test('criar conta pelo painel: senha temporária, produto e email repetido', async ({
  page,
  browser,
}) => {
  const admin = await createAccount('admin-create', true);
  const newEmail = studentEmail('created-by-admin');
  await signIn(page, admin.email, PASSWORD, '/admin/contas');
  await page.getByRole('link', { name: 'Criar conta' }).click();
  await expect(page).toHaveURL(/\/admin\/contas\/nova$/);
  await expectNoA11yViolations(page);

  // A validação vem do servidor e aparece nos campos, sem o balão nativo do navegador.
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page.getByText('Escreva o nome completo (2 a 120 letras).')).toBeVisible();
  await expect(page.getByText('Escreva um email válido.')).toBeVisible();
  await expect(page.getByLabel('Nome completo')).toBeFocused();

  // Email que já existe: avisa no campo e mantém o que foi digitado.
  await page.getByLabel('Nome completo').fill('Conta Repetida');
  await page.getByRole('textbox', { name: 'Email' }).fill(admin.email);
  await page.getByRole('checkbox', { name: 'SLL' }).check();
  await page.locator('[name="termDate-sll"]').fill(brasiliaDate(new Date()));
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page.getByText('Já existe uma conta com esse email.')).toBeVisible();
  await expect(page.getByLabel('Nome completo')).toHaveValue('Conta Repetida');
  await expect(page.getByRole('checkbox', { name: 'SLL' })).toBeChecked();

  await page.getByRole('textbox', { name: 'Email' }).fill(newEmail);
  await page.getByRole('radio', { name: /senha temporária/ }).check();
  await page.getByRole('textbox', { name: 'Senha temporária' }).fill('temporaria-123');
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page).toHaveURL(/\/admin\/contas\/[^/]+\?criada=senha$/);
  await expect(
    page.getByText('Conta criada com a senha temporária.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Resumo', exact: true })).toContainText('SLL');

  // Ela entra com a senha temporária e precisa criar outra antes de tudo.
  const studentContext = await browser.newContext();
  try {
    const studentPage = await studentContext.newPage();
    await signIn(studentPage, newEmail, 'temporaria-123');
    await expect(studentPage).toHaveURL(/\/primeiro-acesso/);
  } finally {
    await studentContext.close();
  }
});
