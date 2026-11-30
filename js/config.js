'use strict';
/* Which Supabase project the app talks to. The publishable key is safe in a web page:
   it only identifies the project; every rule is enforced by the database. */
const NOO = {
  url: 'https://wwlovvasjlpuybnkcuyn.supabase.co',
  key: 'sb_publishable_t2DdSi_Xag0jJ52ApZMjBA_YuSVJ8xi',
  bucket: 'farm',
  /* Email + password sign-in needs an email service for confirmation and reset emails.
     Turn this on once one is connected in Supabase (Authentication → Emails → SMTP). Until then: Google only. */
  passwordSignIn: false,
};
