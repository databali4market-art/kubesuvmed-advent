# Postup: nový kampaňový web na Firebase (podle Medového adventu 2026)

Ověřený postup z projektů Medový advent (Kubešova medová manufaktura) a Mobil Maják.
Body jdou po sobě – co je **tučně „ručně“**, musí udělat majitel účtů (Claude tam nemá přístup).

---

## 1. Repozitář a větve

- Vite + React + TypeScript, repo na GitHubu (`databali4market-art/<projekt>`), **soukromé** (zdarma 2 000 min Actions/měsíc – stačí).
- Větve:
  - `main` → po každém pushi **testovací web** `https://<projekt>-test.web.app`
  - `produkce` → **ostrý web** na vlastní doméně. Do `produkce` se jen „posouvá“ hotový `main`, nic se tam necommituje přímo.
- Nasazení dělá GitHub Actions (`.github/workflows/deploy.yml` – zkopírovat z tohoto repa a přepsat `PROJECT` a `TEST_SITE`).
- Náhled na GitHub Pages už **nepoužíváme** (na soukromém repu nefunguje, a odemčený náhled je veřejný).

## 2. Firebase projekt (ručně, ~15 min)

1. **Ručně:** console.firebase.google.com → Add project → přidat **Web app** → zkopírovat konfiguraci (Claude ji vloží do `src/config.ts`).
2. **Ručně:** tarif **Blaze** (platba podle použití; u kampaně v řádu korun, ale nehrozí výpadek po vyčerpání limitů). Nastavit si v Google Cloud → Billing → **Budget alert** (např. 200 Kč).
3. **Ručně:** Authentication → Get started → zapnout:
   - **Google** (e-mail podpory),
   - **Email/Password** + **Email link (passwordless sign-in)**.
4. **Ručně:** Authentication → Settings → **Authorized domains**: ostrá doména, `<projekt>-test.web.app` (`web.app` a `firebaseapp.com` projektu tam jsou samy).
5. Firestore databázi (`eur3`) i druhý hosting web (`<projekt>-test`) **založí nasazení samo**.

## 3. Klíč pro GitHub (ručně, jednou)

1. Firebase → Project settings → **Service accounts** → *Generate new private key*.
2. GitHub repo → Settings → Secrets and variables → Actions → **New repository secret** `FIREBASE_SERVICE_ACCOUNT` = celý obsah JSON souboru. Soubor pak smazat.
3. Google Cloud → **IAM** → účet `firebase-adminsdk-…@<projekt>.iam.gserviceaccount.com` → tužka → přidat role:
   - **Service Usage Consumer**
   - **Firebase Rules Admin** ← bez ní se pravidla databáze nenahrají a musí se vkládat ručně.

## 4. Doména (ručně, s Claudem)

1. **Nejdřív zjistit, kdo doménu skutečně spravuje DNS** (nameservery). U Kubeše byla doména u WEDOSu, ale DNS spravuje **Shoptet** – záznam ve WEDOSu nic nedělal. Claude to umí ověřit.
2. U správce DNS přidat **CNAME** `advent` (nebo jiná subdoména) → `<projekt>.web.app`.
3. Firebase → Hosting → **Add custom domain** → stejná subdoména → počkat na certifikát (HTTPS naběhne do několika hodin).
4. Google Cloud → APIs & Services → Credentials → OAuth klient „Web client (auto created…)“ → **Authorized redirect URIs** → `https://<doména>/__/auth/handler`.
5. V kódu se `authDomain` na ostré doméně přepíná na vlastní doménu → přihlášení Googlem spolehlivě funguje i v **Safari / na iPhonu**.
6. Volitelně: Google Cloud → OAuth consent screen / Branding → název firmy, logo, odkaz na zásady.

## 5. Přihlašovací e-maily (aby chodily i na Seznam)

Výchozí odesílatel `noreply@<projekt>.firebaseapp.com` padá na Seznamu do spamu nebo se ztrácí. Proto **vždy vlastní SMTP z firemní domény**:

1. **Ručně:** založit schránku `noreply@<firma>.cz` u poskytovatele pošty firmy.
2. Firebase → Authentication → **Templates** → **SMTP settings** → Enable:

   | Poskytovatel | Server | Port | Zabezpečení |
   | --- | --- | --- | --- |
   | Shoptet (MX `mx1.myshoptet.com`) | `mbox.myshoptet.com` | 587 | STARTTLS |
   | WEDOS | `wes1-smtp.wedos.net` | 465 | SSL |
   | Seznam Email Profi | `smtp.seznam.cz` | 465 | SSL |
   | Google Workspace | `smtp.gmail.com` (heslo aplikace) | 465 | SSL |
   | Microsoft 365 | `smtp.office365.com` | 587 | STARTTLS |

   Uživatel = celá adresa schránky, heslo = heslo schránky. **Při změně hesla schránky změnit i tady.**
3. Templates → **Template language: Czech**, u „Email address sign-in“ jméno odesílatele = název firmy, předmět např. „Přihlášení do …“.
4. DNS neměnit – SPF/DKIM poskytovatele pošty už doména obvykle má (zkontrolovat v DNS: TXT `v=spf1 …` a `…_domainkey`).
5. Na ostatní firemní poštu to nemá vliv – Firebase se jen přihlašuje do jedné schránky a z ní odesílá.

## 6. Bezpečnost (vždy před spuštěním)

- **Pravidla Firestore** (`firestore.rules`):
  - zápis jen vlastního dokumentu a jen s **ověřeným e-mailem** (`email_verified == true`) – brání podvrženým souhlasům s newsletterem,
  - povolená pole přes `keys().hasOnly([...])`, e-mail v profilu = e-mail z přihlášení,
  - soutěžní odpovědi jen jednou, jen v termínu soutěže (`request.time`), max. délka,
  - správce = konkrétní ověřený e-mail (`isAdmin()`), čte vše; nikdo nemaže.
  - Otestovat v emulátoru (Claude to umí: `firebase emulators:exec`).
- **Export CSV** pro správce: hodnoty začínající `= + - @` prefixovat apostrofem (ochrana proti vzorcům v Excelu).
- **Ručně – omezení API klíče:** Google Cloud → APIs & Services → Credentials → *Browser key (auto created by Firebase)* → Application restrictions → **Websites**:
  - `https://<doména>/*`
  - `https://<projekt>.web.app/*`
  - `https://<projekt>.firebaseapp.com/*`
  - `https://<projekt>-test.web.app/*`

  Varování o „active usage“ (např. Geocoding) = roboti zkoušející klíč z GitHubu → potvrdit **UPDATE**.
- **Ručně:** APIs & Services → Enabled APIs → vypnout, co web nepotřebuje (Maps, Geocoding…).
- **Ručně:** dvoufázové ověření na Google účtu správce.
- Claude po úpravě ověří: přihlášení z povolených webů projde, mimo prohlížeč / z cizího webu je odmítnuto, databáze bez přihlášení nic nevydá.

## 7. Testování před spuštěním

- Testovací web `<projekt>-test.web.app` = vše z `main`.
- **Testovací režim i na ostré doméně**: `?test=TAJNÝ_KLÍČ&datum=N` simuluje den, přihlášení zůstává povinné, data se ukládají odděleně (`…Preview`, `…_nahled_…`) a do exportu soutěže se nepočítají.
- Projít: přihlášení Google (i iPhone/Safari), přihlášení odkazem (i na **seznam.cz** adresu), otevření okének, soutěž, „Moje dárky“, `/?admin` → stažení všech CSV.

## 8. Spuštění

1. `main` → `produkce` (Claude posune větev **jen na výslovný pokyn**).
2. **„Nasaď a ukliď“**: testovací klíč a náhled se vypnou (fungují jen při `npm run dev`, v sestaveném webu klíče nejsou), odebrat GitHub Pages.
3. **Ručně:** GitHub → Settings → Pages → Unpublish; repo přepnout na **soukromé**.
4. Ověřit `/?admin` na ostré doméně.

## 9. Během kampaně

- Před každým newsletterem stáhnout **čerstvé** CSV (lidé mohou souhlas odvolat). Testovací účty z exportu kontaktů vyřadit.
- Soutěž: export odpovědí → vylosovat ze správných → kontaktovat výherce.
- Změna textů/obsahu: Claude → `main` → kontrola na testovacím webu → `produkce`.

## Na co jsme narazili (ať se to neopakuje)

| Problém | Řešení |
| --- | --- |
| Doména nefungovala (NXDOMAIN) | DNS spravoval jiný poskytovatel (Shoptet), než u koho je doména (WEDOS) |
| Pravidla se nenahrávala (403) | klíč potřebuje roli **Firebase Rules Admin** |
| Přihlášení Googlem v Safari | `authDomain` = vlastní doména + redirect URI `/__/auth/handler` |
| Přihlašovací e-maily nechodily na Seznam | vlastní SMTP z firemní schránky |
| Ošklivá adresa testovacího webu (`--test-xyz`) | druhý hosting web `<projekt>-test.web.app` místo preview kanálu |
| Obsah okna se nevešel / nešel posunout | `max-height` + `overflow: auto` na těle okna, otestovat na všech dnech a mobilu |
| Rozmazané kresby | používat SVG vektory z podkladů (.ai), ne PNG/JPG |
| Varování „active usage“ u klíče | roboti z GitHubu – potvrdit UPDATE, nepotřebná API vypnout |
