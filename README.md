# JSC #7032 — Find Our Weekly Meeting Time

A small scheduling poll for a group of six. Members open a private link, mark when they're free, and send it. No account needed. The moderator signs in to a separate page to see everyone's answers and the best meeting times.

There is nothing to install or build. The website is plain HTML, CSS, and JavaScript on GitHub Pages. Answers are stored in a free Supabase database.

| File | What it is |
| --- | --- |
| `index.html` | The page members fill in |
| `moderator.html` | Your private dashboard |
| `js/config.js` | **The only file you need to edit** |
| `supabase/schema.sql` | Creates the database and its access rules |
| `supabase/add-moderator.sql` | Makes you the moderator |

## 1. Set up Supabase

1. Create a free account at [supabase.com](https://supabase.com) and make a **New project**. Choose a US region. Supabase asks for a database password: save it in your password manager. This website never uses it.
2. When the project is ready, open **SQL Editor** and start a new query.
3. Paste in everything from `supabase/schema.sql` and press **Run**. You should see a success message. If Supabase warns about "destructive operations", that's expected: the script replaces its own access rules. It doesn't delete responses.
4. Find your **Project URL** and **publishable key**. The **Connect** button at the top of the project shows both. The key is also in **Project Settings > API Keys** and starts with `sb_publishable_`.
5. Open `js/config.js` in a text editor and replace the two placeholder values.

The publishable key is meant to be public, so it's fine on GitHub. **Never use a key labelled `secret` or `service_role`.** Those skip all the access rules.

## 2. Set up your moderator sign-in

1. In Supabase, go to **Authentication > Users > Add user > Create new user**. Enter your email and a strong password, and keep **Auto Confirm User** on.
2. Open **SQL Editor**, paste in `supabase/add-moderator.sql`, change `you@example.com` to your email, and press **Run**. It should say you are now the moderator. Edit the email in Supabase only, not in the file you upload.
3. In the **Authentication** sign-in settings, turn off **Allow new users to sign up**. This is an extra precaution. Even with an account, a stranger could not see anything.

## 3. Put the website on GitHub Pages

1. On [github.com](https://github.com), create a new **public** repository, for example `jsc-7032`. Free accounts need a public repository for Pages. The answers are never stored there.
2. Choose **uploading an existing file** and drag in everything *inside* this folder, including the subfolders. Press **Commit changes**.
3. Go to **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`. Press **Save**.
4. After a minute or two, your site is at `https://YOUR-USERNAME.github.io/jsc-7032/`.

Opening that address directly shows "You need an invite link". That's correct.

## 4. Share the link with your group

1. Sign in to the moderator page (step 5) and press **Copy invite link**.
2. Open it yourself first and answer the poll. You're one of the six.
3. Send the link to the other five in a private message. Anyone who has it can answer, so don't post it publicly.

After saving, each person gets a **private edit link** for changing their answers later. The browser they used also remembers them. If someone loses their link, press **New edit link** next to their name on your dashboard and send it only to them.

## 5. Open your dashboard

Go to `https://YOUR-USERNAME.github.io/jsc-7032/moderator.html` and sign in with the email and password from step 2.

- **Best times to meet** only counts people who are free for the whole 60 or 90 minutes. Times are shown in all three zones.
- **Group availability** shows how many people are free at each time. Use **Show** to see one person.
- **Export CSV** opens in Excel, Numbers, or Google Sheets. Times in it are Pacific.

If you forget your password, open your user under **Authentication > Users** in Supabase. The simplest fix is to delete that user, then repeat step 2. Responses are not affected.

## 6. Use it again later

The poll asks about a usual week, so there are no dates to update. When schedules change, ask people to open their edit link and save again.

To start fresh, use **Reset poll** on the dashboard. Tick the box to make a new invite link as well. All older invite and edit links then stop working. You can also change the group size under **Poll settings**.

## Good to know

- **Free Supabase projects pause after about a week without activity.** If the site says it can't reach the server, open your project in Supabase and press **Restore**.
- **Daylight saving time:** the meeting is fixed to Pacific Time. Pacific, Mountain, and Central change their clocks on the same dates, so everyone's local time stays the same all year. Most of Arizona doesn't change its clocks, so for a member there the meeting moves by an hour in March and November. The poll tells them this.
- **Duplicates:** each name can answer once, and responses stop at your group size. If someone answers twice under different names, press **Remove** next to the extra one.
- **Hours:** 8 AM to 6 PM Pacific is built in. Changing it means changing the code.

## How answers stay private

- Without signing in, a visitor can't read or change any table. They can only call three database functions, and each one checks the invite code.
- An edit link opens one person's answers only. The database keeps a fingerprint of it, not the link itself.
- Reading all responses requires signing in *and* being in the `moderators` table. The database enforces this, not the web page.
