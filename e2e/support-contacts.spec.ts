import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { SUPPORT_CONTACTS, SUPPORT_TOPICS } from '@/features/support/contacts';
import { closeDatabase, database, PASSWORD, studentEmail } from './support/students';
import { expectNoA11yViolations, signIn, studentIp } from './support/auth';
import { assertTestDatabase } from './support/cleanup';

test.afterEach(async () => {
  assertTestDatabase();
  await database().query(
    `delete from support_contacts where (topic, phone) in
      (('lessons','11999990002'), ('shipping','11999990003'),
       ('technical','11999991230'), ('technical',''), ('ombudsman','11999991231'))`,
  );
});
test.afterAll(closeDatabase);
test.setTimeout(120_000);

const clickCount = async (source: 'platform' | 'login', userId: string | null) => {
  const { rows } = await database().query<{ count: number }>(
    `select count(*)::int as count from support_whatsapp_clicks
     where topic = 'technical' and source = $1 and user_id is not distinct from $2`,
    [source, userId],
  );
  return rows[0]?.count;
};
const clickHeaders = {
  'sec-fetch-mode': 'navigate',
  'sec-fetch-dest': 'document',
  'sec-fetch-user': '?1',
};
const checkRedirect = async (
  client: APIRequestContext,
  path: string,
  headers: Record<string, string>,
) => {
  const response = await client.get(path, { headers, maxRedirects: 0 });
  expect(response.status()).toBe(302);
  expect(response.headers().location).toMatch(/^https:\/\/wa[.]me\//);
};
test('administrators configure support contacts and students see the saved departments', async ({
  page,
  browser,
  request,
}) => {
  const attempt = randomUUID();
  const email = studentEmail(`support-admin-${attempt}`);
  await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Support administrator',
      role: 'admin',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  const memberEmail = studentEmail(`support-member-${attempt}`);
  const { user: member } = await auth.api.createUser({
    body: {
      email: memberEmail,
      password: PASSWORD,
      name: 'Ana Support',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  await database().query(
    `with granted as (
      insert into manual_product_grants (user_id, product, expires_at)
      values ($1, 'sll', now() + interval '1 day')
      returning user_id, product
    )
    insert into student_products (user_id, product) select user_id, product from granted`,
    [member.id],
  );
  await database().query(
    `insert into support_contacts (topic, phone) values
      ('lessons', '11999990002'), ('shipping', '11999990003')`,
  );
  await signIn(page, email, PASSWORD, '/admin/suporte');
  await expect(page.getByRole('heading', { name: 'Contatos por assunto' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /WhatsApp de/ })).toHaveCount(2);
  await expect(page.getByRole('group', { name: 'Mylena', exact: true })).toContainText(
    'Envio Velox',
  );
  await expect(page.getByRole('group', { name: 'Dani', exact: true })).toContainText('Reembolso');
  await expect(page.locator('#whatsapp').getByText('Em breve', { exact: true })).toHaveCount(2);
  await expect(page.getByText(/Rackel|Nabila/)).toHaveCount(0);

  const context = await browser.newContext();
  const student = await context.newPage();
  try {
    await signIn(student, memberEmail, PASSWORD, '/perfil');
    const support = student.getByRole('region', { name: 'Precisa de ajuda?' });
    await expect(support.getByText(/Em breve/)).toHaveCount(6);
    // Without phone numbers, only the privacy policy remains linked.
    await expect(support.getByRole('link')).toHaveCount(1);
    expect((await student.goto('/admin/suporte'))?.status()).toBe(404);
    await student.goto('/perfil');

    const technicalPhone = page.getByLabel('WhatsApp de Mylena');
    const ombudsmanPhone = page.getByLabel('WhatsApp de Dani');
    await ombudsmanPhone.fill('+55 (11) 99999-1231');
    await technicalPhone.fill('123');
    await page.getByRole('button', { name: 'Salvar contatos' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Confira o WhatsApp de Mylena' }),
    ).toContainText('Confira o WhatsApp de Mylena');
    await expect(technicalPhone).toBeFocused();
    await expect(technicalPhone).toHaveValue('123');
    await expect(ombudsmanPhone).toHaveValue('+55 (11) 99999-1231');
    expect((await database().query('select * from support_contacts')).rows).toHaveLength(2);
    for (const [index, contact] of SUPPORT_CONTACTS.entries()) {
      await page.getByLabel(`WhatsApp de ${contact.name}`).fill(`+55 (11) 99999-123${index}`);
    }
    await page.getByRole('button', { name: 'Salvar contatos' }).click();
    await expect(
      page.getByText('Contatos de suporte salvos.', { exact: true }).first(),
    ).toBeVisible();
    await expect(page.locator('#whatsapp').getByText('Configurado', { exact: true })).toHaveCount(
      2,
    );
    await page.reload();
    await expect(page.getByLabel('WhatsApp de Mylena')).toHaveValue('11999991230');
    await expect(page.getByLabel('WhatsApp de Dani')).toHaveValue('11999991231');
    await student.reload();
    await expect(support.getByRole('link')).toHaveCount(7);
    await expect(support.getByText(/Rackel|Nabila/)).toHaveCount(0);
    for (const topic of SUPPORT_TOPICS) {
      const index = SUPPORT_CONTACTS.findIndex((contact) => contact.id === topic.contactId);
      await expect(
        support.getByRole('link', {
          name: `Falar com ${topic.name} sobre ${topic.title} no WhatsApp`,
          exact: false,
        }),
      ).toHaveAttribute('href', new RegExp(`^https://wa[.]me/551199999123${index}[?]text=`));
      const response = await student.request.get(`/suporte/whatsapp/${topic.id}`, {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(302);
      expect(response.headers().location).toMatch(
        new RegExp(`^https://wa[.]me/551199999123${index}[?]text=`),
      );
    }

    const technical = '/suporte/whatsapp/technical';
    await checkRedirect(request, `${technical}?origem=login`, {
      ...clickHeaders,
      'x-forwarded-for': '203.0.113.4',
      'sec-purpose': 'prefetch',
    });
    await checkRedirect(student.request, technical, {});
    await checkRedirect(student.request, technical, {
      ...clickHeaders,
      'x-forwarded-for': studentIp(memberEmail),
    });
    await expect.poll(() => clickCount('platform', member.id)).toBe(1);
    expect(await clickCount('login', null)).toBe(0);

    // Concurrent legitimate-looking requests share the same budget while the links stay usable.
    await Promise.all(
      Array.from({ length: 14 }, () =>
        checkRedirect(request, `${technical}?origem=login`, {
          ...clickHeaders,
          'x-forwarded-for': '203.0.113.5',
        }),
      ),
    );
    await expect.poll(() => clickCount('login', null)).toBe(12);

    const publicContext = await browser.newContext({
      javaScriptEnabled: false,
      extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.6' },
    });
    try {
      await publicContext.route('https://wa.me/**', (route) => route.fulfill({ status: 204 }));
      const publicHelp = await publicContext.newPage();
      await publicHelp.goto('/suporte/acesso');
      const opened = publicContext.waitForEvent('request', {
        predicate: (outgoing) => new URL(outgoing.url()).hostname === 'wa.me',
      });
      await publicHelp.getByRole('link', { name: /Chamar Mylena no WhatsApp/ }).click();
      expect((await opened).url()).toMatch(/^https:\/\/wa[.]me\//);
      await expect.poll(() => clickCount('login', null)).toBe(13);
    } finally {
      await publicContext.close();
    }

    for (const mobile of [false, true]) {
      for (const dark of [false, true]) {
        const size = mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 };
        for (const target of [page, student]) {
          await target.setViewportSize(size);
          await target.evaluate(
            (theme) => {
              localStorage.setItem('theme', theme);
            },
            dark ? 'dark' : 'light',
          );
          await target.reload();
          await expectNoA11yViolations(target);
          expect(
            await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await target.screenshot({
            path: `.data/support-${target === page ? 'admin' : 'member'}-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
            fullPage: true,
          });
        }

        const cards = await page.locator('#whatsapp fieldset').evaluateAll((elements) =>
          elements.map((element) => {
            const { height, width } = element.getBoundingClientRect();
            return {
              height,
              width,
              inputTop: element.querySelector('input')?.getBoundingClientRect().top ?? 0,
            };
          }),
        );
        expect(cards).toHaveLength(2);
        expect(Math.abs(cards[0]!.height - cards[1]!.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(cards[0]!.width - cards[1]!.width)).toBeLessThanOrEqual(1);

        if (!mobile) {
          expect(Math.abs(cards[0]!.inputTop - cards[1]!.inputTop)).toBeLessThanOrEqual(1);
        }

        await student.goto('/sll/cursos');
        await expect(student).toHaveURL(/\/sll\/cursos$/);

        if (mobile) {
          await student.locator('summary').filter({ hasText: 'Seções do SLL' }).click();
        }

        const navigation = student.getByRole('navigation', { name: 'Seções do SLL' });
        const courses = navigation.getByRole('link', {
          name: 'Cursos Complementares',
          exact: true,
        });
        const supportLink = student.getByRole('link', { name: 'Suporte', exact: true });
        await expect(courses).toBeVisible();
        await expect(supportLink).toBeInViewport();
        await expect(supportLink).toHaveAttribute('href', '/perfil#suporte');
        await expect(supportLink).not.toHaveAttribute('aria-current', /.+/);
        await supportLink.press('Enter');
        await expect(student).toHaveURL(/\/perfil#suporte$/);
        await expect(support).toBeInViewport();
      }
    }

    await student.goto('/sll/cursos');
    await student.getByRole('button', { name: 'Sua conta' }).click();
    await student.getByRole('menuitem', { name: 'Suporte no WhatsApp' }).click();
    await expect(student).toHaveURL(/\/perfil#suporte$/);
    await expect(student).toHaveTitle(/^Seu perfil/);
    await expectNoA11yViolations(student);

    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    try {
      const noJs = await noJsContext.newPage();
      await signIn(noJs, email, PASSWORD, '/admin/suporte');
      await noJs.getByLabel('WhatsApp de Mylena').fill('123');
      await noJs.getByLabel('WhatsApp de Dani').fill('+55 (11) 99999-1231');
      await noJs.getByRole('button', { name: 'Salvar contatos' }).click();
      await expect(noJs.getByRole('alert')).toContainText('Confira o WhatsApp de Mylena');
      await expect(noJs.getByLabel('WhatsApp de Dani')).toHaveValue('+55 (11) 99999-1231');

      await noJs.getByLabel('WhatsApp de Mylena').fill('');
      await noJs.getByRole('button', { name: 'Salvar contatos' }).click();
      await expect(
        noJs.getByText('Contatos de suporte salvos.', { exact: true }).first(),
      ).toBeVisible();
      await student.reload();
      await expect(support.getByRole('link')).toHaveCount(5);
      await expect(support.getByText('Mylena · Em breve')).toHaveCount(2);
      const response = await student.request.get('/suporte/whatsapp/shipping', {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(303);
      expect(new URL(response.headers().location ?? '').pathname).toBe('/suporte');
    } finally {
      await noJsContext.close();
    }
  } finally {
    await context.close();
  }
});
