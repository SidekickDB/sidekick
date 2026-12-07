import { useContext, useState, useEffect } from 'react';
import config from '@/lib/config';
import { jsonMutate } from '@/lib/fetch';
import { TokenContext } from '@/lib/contexts';
import { SidekickApp } from '@/lib/types';
// SidekickDB: on the dashboard's shadcn parts and colour tokens (Solid Glass).
import {
  ActionButton,
  Badge,
  Button,
  Card,
  CodeEditor,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Content,
  Dialog,
  Label,
  SubsectionHeading,
  TextInput,
  ToggleGroup,
  useDialog,
} from '@/components/dash/ui';
import { displaySidekickStandardError, useForm } from '@/lib/hooks/useForm';
import { errorToast, successToast } from '@/lib/toast';
import clsx from 'clsx';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { useFetchedDash } from '../MainDashLayout';
import { useDarkMode } from '../DarkModeToggle';
import { useCustomSenderVerification } from '@/lib/hooks/useCustomSenderVerification';

export type EmailValues = {
  from: string;
  subject: string;
  bodyHtml: string;
  senderEmail: string;
};

export type SenderVerificationInfo = {
  ID: number;
  EmailAddress: string;
  Confirmed: boolean;
  DKIMHost?: string;
  DKIMPendingHost?: string;
  DKIMPendingTextValue?: string;
  DKIMTextValue?: string;
  ReturnPathDomain: string;
  ReturnPathDomainCNAMEValue: string;
};

// Mirror the server's `friendly-expiration` (magic_code_auth.clj).
function expirationLabel(minutes: number | null) {
  const m = minutes ?? 10;
  if (m >= 60) {
    const hours = Math.floor(m / 60);
    return `${hours} hour${hours > 1 ? 's' : ''}`;
  }
  return `${m} minute${m > 1 ? 's' : ''}`;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const DEFAULT_MAGIC_CODE_SUBJECT = '{code} is your code for {app_title}';

// Fill template variables with sample values the same way the server does
// (literal {var} replace). Body values are HTML-escaped; subjects/plain text
// are not. Shared by the editor preview and the auth landing summary.
export function substituteSampleVars(
  template: string,
  app: SidekickApp,
  escape = false,
): string {
  const v = (raw: string) => (escape ? escapeHtml(raw) : raw);
  return (template ?? '')
    .replace(/\{code\}/g, v('123456'))
    .replace(/\{app_title\}/g, v(app.title))
    .replace(/\{user_email\}/g, v('happyuser@gmail.com'))
    .replace(
      /\{expiration\}/g,
      v(expirationLabel(app.magic_code_expiry_minutes)),
    );
}

export function Email({
  app,
  defaultSenderEmail,
}: {
  app: SidekickApp;
  defaultSenderEmail: string;
}) {
  const dashResponse = useFetchedDash();
  const template = app.magic_code_email_template;
  const token = useContext(TokenContext);
  const [customSender, setCustomSender] = useState(Boolean(template?.email));
  const [showDnsRecords, setShowDnsRecords] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [bodyTab, setBodyTab] = useState<'edit' | 'preview'>('edit');
  const verification = useCustomSenderVerification(app);

  const { darkMode } = useDarkMode();

  async function onSubmit(values: EmailValues) {
    return dashResponse
      .optimisticUpdate(
        jsonMutate<{ id: string }>(
          `${config.apiURI}/dash/apps/${app.id}/email_templates`,
          {
            body: {
              'email-type': 'magic-code',
              subject: values.subject,
              body: values.bodyHtml,
              'sender-email': values.senderEmail,
              'sender-name': values.from,
            },
            token,
          },
        ),
      )
      .then(
        async () => {
          successToast('Email template saved!');
          if (values.senderEmail) {
            const res = await verification.refetch();
            if (!res?.server?.['verified?']) {
              verification
                .sendCode()
                .then(() => {
                  successToast(
                    `Verification code sent to ${values.senderEmail}`,
                  );
                })
                .catch((error) => {
                  if (error?.body?.message) {
                    errorToast(
                      `Failed to send verification code: ${error.body.message}`,
                    );
                  } else {
                    errorToast(
                      `Failed to send verification code: ${error instanceof Error ? error.message : String(error)}`,
                    );
                  }
                });
            }
          }
        },
        (errorRes) =>
          displaySidekickStandardError(errorRes, form, {
            'sender-email': 'senderEmail',
            'sender-name': 'from',
            body: 'bodyHtml',
            subject: 'subject',
          }),
      );
  }

  const form = useForm<EmailValues>({
    onSubmit,
    submitLabel: 'Save changes',
    submittingLabel: 'Saving...',
    validators: {
      subject: validateTemplate,
      bodyHtml: validateTemplate,
    },
    initial: template
      ? {
          subject: template.subject,
          bodyHtml: template.body,
          from: template.name ?? '',
          senderEmail: template.email ?? '',
        }
      : formDefaults,
  });

  useEffect(() => {
    if (template?.email) {
      verification.refetch();
    }
  }, []);

  const subjectValue = form.inputProps('subject').value as string;
  const bodyValue = form.inputProps('bodyHtml').value as string;
  const fromValue = form.inputProps('from').value as string;
  const senderEmailValue = form.inputProps('senderEmail').value as string;

  const senderInfo = verification.raw.data?.verification ?? null;
  const fullyVerified =
    verification.postmarkVerified && verification.sidekickVerified;

  const previewBody = substituteSampleVars(bodyValue, app, true);
  const previewSubject = substituteSampleVars(subjectValue, app);
  const previewFrom = fromValue || app.title;

  const useSidekickSender = () => {
    setCustomSender(false);
    form.inputProps('senderEmail').onChange('');
  };

  const handleSendTest = async () => {
    setIsSendingTest(true);
    try {
      const res = await jsonMutate<{ 'sent-to': string }>(
        `${config.apiURI}/dash/apps/${app.id}/send-test-email`,
        {
          token,
          body: {
            to: dashResponse.data.user.email,
            subject: subjectValue,
            body: bodyValue,
            'sender-name': fromValue || undefined,
            'sender-email': senderEmailValue || undefined,
          },
        },
      );
      successToast(`Test email sent to ${res['sent-to'] ?? 'your inbox'}`);
    } catch (e) {
      console.error(e);
      errorToast('Failed to send test email');
    } finally {
      setIsSendingTest(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <form {...form.formProps()} className="flex flex-col gap-6">
        <TextInput
          {...form.inputProps('subject')}
          label="Subject"
          placeholder="Your code for {app_title} is {code}"
        />

        <div className="flex flex-col gap-3">
          <TextInput
            {...form.inputProps('from')}
            label="Sender name"
            placeholder={app.title}
          />

          <div className="flex flex-col gap-1.5">
            <Label>Sender email</Label>
            {customSender ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="grow">
                    <TextInput
                      {...form.inputProps('senderEmail')}
                      placeholder="you@yourdomain.com"
                    />
                  </div>
                  {senderInfo ? (
                    <Badge
                      className={clsx(
                        fullyVerified
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
                      )}
                    >
                      {fullyVerified ? 'Verified' : 'Pending'}
                    </Badge>
                  ) : null}
                </div>

                {!senderInfo ? (
                  <p className="text-muted-foreground text-sm">
                    Save to email a confirmation link to this address.
                  </p>
                ) : (
                  <Card className="gap-0 divide-y py-0">
                    <div className="flex flex-col gap-1 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          Domain confirmation
                        </span>
                        <StatusLabel
                          loading={verification.loading}
                          verified={verification.postmarkVerified}
                        />
                      </div>
                      {!verification.postmarkVerified ? (
                        <Content className="text-muted-foreground text-sm">
                          Check {senderInfo.EmailAddress} for a confirmation
                          link, then{' '}
                          <button
                            type="button"
                            onClick={() => verification.refetch()}
                            className="text-blue-600 hover:underline dark:text-blue-400"
                          >
                            {verification.loading ? 'refreshing…' : 'refresh'}
                          </button>
                        </Content>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          Email confirmation
                        </span>
                        <StatusLabel
                          loading={verification.loading}
                          verified={verification.sidekickVerified}
                        />
                      </div>
                      {!verification.sidekickVerified ? (
                        <SenderOtpVerification verification={verification} />
                      ) : null}
                    </div>

                    <Collapsible
                      open={showDnsRecords}
                      onOpenChange={setShowDnsRecords}
                    >
                      <CollapsibleTrigger className="hover:bg-muted flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-left text-sm">
                        <span>
                          DNS records{' '}
                          <span className="text-muted-foreground">
                            (optional, improves deliverability)
                          </span>
                        </span>
                        {showDnsRecords ? (
                          <ChevronUpIcon className="text-muted-foreground size-3.5" />
                        ) : (
                          <ChevronDownIcon className="text-muted-foreground size-3.5" />
                        )}
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="flex flex-col gap-3 border-t p-3">
                          <DnsRecord
                            label="DKIM"
                            type="TXT"
                            host={
                              senderInfo.DKIMPendingHost || senderInfo.DKIMHost
                            }
                            value={
                              senderInfo.DKIMPendingTextValue ||
                              senderInfo.DKIMTextValue
                            }
                          />
                          <DnsRecord
                            label="Return-Path"
                            type="CNAME"
                            host={senderInfo.ReturnPathDomain}
                            value={senderInfo.ReturnPathDomainCNAMEValue}
                          />
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </Card>
                )}

                <Button
                  variant="subtle"
                  size="mini"
                  onClick={useSidekickSender}
                  className="text-muted-foreground self-start"
                >
                  Use the server's address instead
                </Button>
              </div>
            ) : (
              <div className="bg-muted flex items-center justify-between gap-2 rounded-sm px-3 py-2 text-sm">
                <span>{defaultSenderEmail}</span>
                <Button
                  variant="secondary"
                  size="mini"
                  onClick={() => setCustomSender(true)}
                  className="shrink-0"
                >
                  Use your own domain
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Label>Body</Label>
              <ToggleGroup
                items={[
                  { id: 'edit', label: 'Edit' },
                  { id: 'preview', label: 'Preview' },
                ]}
                selectedId={bodyTab}
                onChange={({ id }) => setBodyTab(id as 'edit' | 'preview')}
                ariaLabel="Body view"
              />
            </div>
            <Button
              type="button"
              variant="subtle"
              size="mini"
              loading={isSendingTest}
              onClick={handleSendTest}
            >
              Send a test email
            </Button>
          </div>

          {bodyTab === 'edit' ? (
            <>
              <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                <span>Variables:</span>
                <VariableName>code</VariableName>
                <VariableName>app_title</VariableName>
                <VariableName>user_email</VariableName>
                <VariableName>expiration</VariableName>
              </div>
              <div
                className={clsx('h-[28rem] overflow-hidden rounded-sm border', {
                  'border-destructive': form.getError('bodyHtml'),
                })}
              >
                <CodeEditor
                  darkMode={darkMode}
                  language="html"
                  {...form.inputProps('bodyHtml')}
                />
              </div>
              {form.getError('bodyHtml') ? (
                <div className="text-destructive text-sm">
                  {form.getError('bodyHtml')}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="overflow-hidden rounded-sm border">
                <div className="bg-muted flex flex-col gap-0.5 border-b px-3 py-2 text-sm">
                  <div className="flex gap-2">
                    <span className="text-muted-foreground w-14 shrink-0">
                      From
                    </span>
                    <span className="truncate">{previewFrom}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-muted-foreground w-14 shrink-0">
                      Subject
                    </span>
                    <span className="truncate font-medium">
                      {previewSubject || '—'}
                    </span>
                  </div>
                </div>
                <iframe
                  title="Email preview"
                  sandbox=""
                  srcDoc={previewBody}
                  className="h-[28rem] w-full bg-white"
                />
              </div>
              <p className="text-muted-foreground text-xs">
                A live approximation. Send a test to see it in a real inbox.
              </p>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          <Button {...form.submitButtonProps()} />
          <ActionButton
            variant="secondary"
            label="Reset to default"
            submitLabel="Resetting..."
            errorMessage="Failed to reset template"
            onClick={async () => {
              if (template?.id) {
                await dashResponse.optimisticUpdate(
                  jsonMutate(
                    `${config.apiURI}/dash/apps/${app.id}/email_templates/${template?.id}`,
                    {
                      method: 'DELETE',
                      token,
                    },
                  ),
                );
              }

              form.reset(formDefaults);
              setCustomSender(false);
              setShowDnsRecords(false);
            }}
          />
        </div>
      </form>

      <MagicCodeExpirationSection app={app} />
    </div>
  );
}

function SenderOtpVerification({
  verification,
}: {
  verification: ReturnType<typeof useCustomSenderVerification>;
}) {
  const [code, setCode] = useState('');
  const normalizedCode = code.replace(/\D/g, '');
  const address = verification.raw.data?.verification?.EmailAddress;

  return (
    <div className="flex flex-col gap-2">
      <Content className="text-muted-foreground text-sm">
        {verification.justSentCode
          ? `We emailed ${address} a six-digit code. Check your inbox and enter it below to confirm you can receive email at this address.`
          : `Send a one-time passcode to ${address}, then enter the 6 digits here to confirm you can receive email at this address.`}
      </Content>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          loading={verification.verifyCode.isMutating}
          onClick={() =>
            verification
              .sendCode()
              .then(() => {
                successToast(`Verification code sent to ${address}`);
              })
              .catch((error) => {
                if (error?.body?.message) {
                  errorToast(
                    `Failed to send verification code: ${error.body.message}`,
                  );
                } else {
                  errorToast(
                    `Failed to send verification code: ${error instanceof Error ? error.message : String(error)}`,
                  );
                }
              })
          }
        >
          {verification.justSentCode ? 'Resend code' : 'Send code'}
        </Button>
        <div className="flex flex-1 items-center gap-2">
          <div className="flex-1">
            <TextInput
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  verification.verifyCode.trigger(normalizedCode);
                }
              }}
              value={code}
              onChange={(e) => setCode(e)}
              placeholder="123456"
              inputMode="numeric"
            />
          </div>
          <Button
            type="button"
            variant="primary"
            className="shrink-0"
            loading={verification.verifyCode.isMutating}
            disabled={normalizedCode.length !== 6}
            onClick={() => verification.verifyCode.trigger(normalizedCode)}
          >
            Verify
          </Button>
        </div>
      </div>
    </div>
  );
}

function StatusLabel({
  loading,
  verified,
}: {
  loading?: boolean;
  verified: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <div
        className={clsx(
          'flex h-3 w-3 items-center justify-center rounded-full',
          loading
            ? 'bg-muted-foreground animate-pulse'
            : verified
              ? 'bg-green-500'
              : 'bg-amber-400',
        )}
      >
        {!loading && verified ? (
          <span className="text-[8px] leading-none text-white">✓</span>
        ) : null}
      </div>
      <span
        className={clsx(
          'text-xs',
          verified
            ? 'font-medium text-green-600 dark:text-green-400'
            : 'text-muted-foreground',
        )}
      >
        {verified ? 'Confirmed' : 'Pending'}
      </span>
    </div>
  );
}

function DnsRecord({
  label,
  type,
  host,
  value,
}: {
  label: string;
  type: string;
  host?: string;
  value?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">{type}</span>
      </div>
      <div>
        <div className="text-muted-foreground mb-1 text-xs">Hostname</div>
        <code className="bg-muted block rounded-sm px-2 py-1 text-xs break-all select-all">
          {host}
        </code>
      </div>
      <div>
        <div className="text-muted-foreground mb-1 text-xs">Value</div>
        <code className="bg-muted block rounded-sm px-2 py-1 text-xs break-all select-all">
          {value}
        </code>
      </div>
    </div>
  );
}

const EXPIRY_OPTIONS = [
  { label: '10 minutes', value: 10 },
  { label: '1 hour', value: 60 },
  { label: '24 hours', value: 1440 },
];

function MagicCodeExpirationSection({ app }: { app: SidekickApp }) {
  const dashResponse = useFetchedDash();
  const token = useContext(TokenContext);
  const dialog = useDialog();
  const currentExpiry = app.magic_code_expiry_minutes ?? undefined;
  const [selected, setSelected] = useState<number | undefined>(currentExpiry);
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!selected) return;
    setIsSaving(true);
    try {
      await dashResponse.optimisticUpdate(
        jsonMutate(
          `${config.apiURI}/dash/apps/${app.id}/set-magic-code-expiry`,
          { body: { expiry: selected }, token },
        ),
      );
      successToast('Magic code expiration updated!');
      dialog.onClose();
    } catch {
      errorToast('Failed to update expiration.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="border-t pt-4">
      <Button
        variant="subtle"
        size="mini"
        className="text-muted-foreground"
        onClick={() => {
          setSelected(currentExpiry);
          dialog.onOpen();
        }}
      >
        Codes expire after {expirationLabel(app.magic_code_expiry_minutes)} ·
        Change
      </Button>
      <Dialog title="Magic Code Lifetime" {...dialog}>
        <div className="flex flex-col gap-4">
          <SubsectionHeading>Magic Code Lifetime</SubsectionHeading>
          <Content className="text-sm">
            Choose how long magic codes remain valid.
          </Content>
          <div className="rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
            <strong>Recommended: 10 minutes.</strong> Shorter lifetimes reduce
            the window for code interception.
          </div>
          <div className="flex flex-col gap-2">
            {EXPIRY_OPTIONS.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer items-center gap-2 rounded border p-3"
              >
                <input
                  type="radio"
                  name="expiry"
                  checked={selected === option.value}
                  onChange={() => setSelected(option.value)}
                />
                <span className="text-sm">{option.label}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={dialog.onClose} variant="subtle">
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              loading={isSaving}
              variant="primary"
              disabled={!selected || selected === currentExpiry}
            >
              Save
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function VariableName({ children }: { children: React.ReactNode }) {
  return (
    <span className="bg-muted rounded-sm px-1 font-mono">
      {'{'}
      {children}
      {'}'}
    </span>
  );
}

const defaultMagicCodeEmailHtml = /* html */ `<div style="background: #f6f6f6; font-family: Helvetica, Arial, sans-serif; line-height: 1.6; font-size: 18px;">
  <div style="max-width: 650px; margin: 0 auto; background: white; padding: 20px;">
    <p><strong>Welcome,</strong></p>
    <p>
      You asked to join {app_title}. To complete your registration, use this
      verification code:
    </p>
    <h2 style="text-align: center"><strong>{code}</strong></h2>
    <p>
      Copy and paste this into the confirmation box, and you'll be on your way.
    </p>
    <p>
      Note: This code will expire in {expiration}, and can only be used once. If
      you didn't request this code, please reply to this email.
    </p>
  </div>
</div>
`;

const formDefaults = {
  subject: DEFAULT_MAGIC_CODE_SUBJECT,
  bodyHtml: defaultMagicCodeEmailHtml,
  from: '',
  senderEmail: '',
};

function validateTemplate(v: string) {
  if (!v.includes('{code}')) {
    return { error: 'Must include the template variable {code}' };
  }
}
