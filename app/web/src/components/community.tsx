// Pieces shared by the community screens: the ways to send a message on,
// the count of unread updates for the menu, and the hand-in of an invite
// code that was waiting in this browser.
import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react';
import { api, ApiError, type Role } from '../api';
import { announceInviteHandedIn, COMMUNITY_CHANGED, dropInvite, keptInvite, whatsAppLink } from '../lib/community';
import { buttonClass } from './ui';

/**
 * Three ways to pass a message on: WhatsApp (where most blood requests in
 * Pakistan travel), the phone's own share sheet where there is one, and
 * copying. Each only prepares the message. The person picks who gets it.
 */
export function ShareButtons({ text, copyText, copyLabel = t('Copy link'), subject }: { text: string; copyText: string; copyLabel?: string; subject: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      // Browsers only allow copying on secure (https) pages. The text can still be selected by hand.
      setCopied(false);
    }
  }

  async function share() {
    try {
      await navigator.share({ title: subject, text });
    } catch {
      // The person closed the share sheet. Nothing to do.
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <a href={whatsAppLink(text)} target="_blank" rel="noopener noreferrer" className={buttonClass('primary')}>
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        {t('Send on WhatsApp')}
        <span className="sr-only"> {t('(opens WhatsApp)')}</span>
      </a>
      {canShare && (
        <button type="button" onClick={share} className={buttonClass('secondary')}>
          <Share2 className="h-4 w-4" aria-hidden="true" />
          {t('Share another way')}
        </button>
      )}
      <button type="button" onClick={copy} className={buttonClass('secondary')}>
        {copied ? <Check className="h-4 w-4 text-green-700" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {copied ? t('Copied') : copyLabel}
      </button>
      <span className="sr-only" role="status">
        {copied ? t('Copied') : ''}
      </span>
    </div>
  );
}

/**
 * How many "reached a hospital" updates a donor has not read, for the menu.
 * Asked once when the signed-in frame opens, and again when a screen says
 * something changed. If it cannot be loaded the menu simply shows no number.
 */
export function useUnseenUpdates(role: Role | undefined): number {
  const [unseen, setUnseen] = useState(0);
  useEffect(() => {
    if (role !== 'DONOR') return;
    let current = true;
    const load = () => {
      api<{ unseen: number }>('/community/unseen')
        .then((answer) => current && setUnseen(Number(answer?.unseen) || 0))
        .catch(() => current && setUnseen(0));
    };
    load();
    window.addEventListener(COMMUNITY_CHANGED, load);
    return () => {
      current = false;
      window.removeEventListener(COMMUNITY_CHANGED, load);
    };
  }, [role]);
  return role === 'DONOR' ? unseen : 0;
}

/**
 * A visitor who opened a friend's invite link had no account yet, so the
 * code was kept in their browser. Once they are signed in as a donor it is
 * handed in here, quietly. If the server says no (the account is not new,
 * the code is wrong), the code is dropped: asking again would not help.
 * If the server cannot be reached it stays for the next try.
 */
export function InviteCarryOver({ role }: { role: Role }) {
  useEffect(() => {
    if (role !== 'DONOR') return;
    const code = keptInvite();
    if (!code) return;
    api('/community/invite/accept', { method: 'POST', body: { code } })
      .then(() => {
        dropInvite();
        announceInviteHandedIn();
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429) dropInvite();
      });
  }, [role]);
  return null;
}
