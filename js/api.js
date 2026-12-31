// The only file that talks to Supabase.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const isConfigured = !/YOUR-/.test(SUPABASE_URL + SUPABASE_KEY);

const MESSAGES = {
  invalid_invite: 'This invite link is no longer valid. Please ask your moderator for the current one.',
  name_taken: 'Someone has already answered with this name. If that was you, open your private edit link, or ask your moderator for a new one. Otherwise, add a last initial.',
  poll_full: 'Everyone in the group has already answered. If you need to change yours, use your private edit link or ask your moderator.',
  bad_input: 'Something in the form was not accepted. Please check your name and notes, then try again.',
  not_moderator: 'This account is not set up as a moderator.',
  invalid_credentials: 'That email and password do not match.',
};

export const randomToken = () =>
  [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

function check({ data, error }) {
  if (!error) return data;
  console.error(error);
  const text = MESSAGES[error.message] ?? MESSAGES[error.code];
  throw new Error(text ?? 'We could not reach the server. Check your connection and try again.');
}

const COLUMNS = 'id,name,time_zone,weekly_slots,notes,created_at,updated_at';

function connect(isModeratorPage) {
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: isModeratorPage, autoRefreshToken: isModeratorPage, detectSessionInUrl: false },
  });
  const rpc = async (name, args) => check(await db.rpc(name, args));
  return {
    // Participant
    getPoll: (invite) => rpc('get_poll', { p_invite: invite }),
    getMyResponse: (invite, token) => rpc('get_my_response', { p_invite: invite, p_edit_token: token }),
    saveResponse: (invite, token, r) => rpc('save_response', {
      p_invite: invite, p_edit_token: token, p_name: r.name, p_time_zone: r.time_zone,
      p_weekly: r.weekly_slots, p_notes: r.notes,
    }),
    // Moderator
    isSignedIn: async () => Boolean((await db.auth.getSession()).data.session),
    signIn: async (email, password) => { check(await db.auth.signInWithPassword({ email, password })); },
    signOut: async () => { await db.auth.signOut({ scope: 'local' }); },
    loadAll: async () => {
      const [poll, responses] = await Promise.all([
        db.from('poll').select('member_count,invite_code').maybeSingle().then(check),
        db.from('responses').select(COLUMNS).order('created_at').then(check),
      ]);
      return { poll, responses };  // poll is null when the account is not a moderator
    },
    updatePoll: async (changes) => { check(await db.from('poll').update(changes).eq('id', 1).select('member_count').single()); },
    removeResponse: async (id) => { check(await db.from('responses').delete().eq('id', id)); },
    replaceEditToken: (id, token) => rpc('replace_edit_token', { p_response_id: id, p_edit_token: token }),
    resetPoll: (newInvite) => rpc('reset_poll', { p_new_invite: newInvite }),
  };
}

export async function createApi({ moderator = false } = {}) {
  return connect(moderator);
}
