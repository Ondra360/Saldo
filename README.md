# Saldo
Česká aplikace pro evidenci vystavených faktur v Kč, úhrady, kontrolu Gmailu a audit. Začíná s prázdnou databází. Všechny přehledy vycházejí z evidovaných faktur a uložených e-mailových nálezů.

## Veřejný odkaz

Po nasazení je vstupní adresa projektu `https://ondra360.github.io/Saldo/`. GitHub Pages zobrazuje vstupní stránku a aplikace běží na Cloudflare Workeru, který zajišťuje registraci, databázi, Gmail a zálohy.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Ondra360/Saldo)

Při prvním nasazení Cloudflare vytvoří databázi D1 podle `wrangler.json`. V nastavení Workeru potom doplňte tajné proměnné `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` a `TOKEN_KEY`. Po nasazení spusťte `npm run pages:url https://<název-workeru>.<účet>.workers.dev`, potvrďte změnu v Gitu a GitHub Pages bude otevírat vlastní funkční aplikaci.

## Záloha účtu

V Nastavení vyberte **Exportovat zálohu**. Soubor JSON obsahuje finanční evidenci a nastavení účtu. Při importu Saldo zkontroluje podpis a zobrazí počty záznamů. Po potvrzení nahradí evidenci aktuálního účtu stavem ze zálohy. Přístup do Gmailu se spravuje samostatně a původní přílohy jsou ve schránce.

Pro obnovu je potřeba stejný účet a podpisový klíč. Při správě hostingu uchovejte odděleně `BACKUP_KEY`, případně `TOKEN_KEY`, pokud slouží také k podepisování záloh. V místním režimu bez těchto klíčů aplikace při prvním spuštění vytvoří `.local/backup.key`. Záloha účtu je čitelný soubor s limitem 12 MB.

## Spuštění na počítači
Je potřeba Node.js 24. Ve Windows rozbalte celý ZIP a otevřete Spustit-Saldo.cmd. Spouštěč otevře aplikaci v prohlížeči. Terminál ponechte otevřený po dobu provozu.

Projekt nemá žádné externí balíčky. Na všech podporovaných systémech ho můžete spustit také z terminálu.
```
npm start
```
Otevřete adresu vypsanou při startu. Výchozí je http://127.0.0.1:4173. Pokud ji používá jiná aplikace, Saldo vybere další volný port. Lokální režim je jednouživatelský a přijímá pouze připojení přes loopback. Data zůstávají v .local/saldo.sqlite i po restartu. Složku .local nezveřejňujte. Před přenosem databáze vypněte aplikaci a zazálohujte celou tuto složku i šifrovací klíč odděleně. Lokální server kontroluje nastavené intervaly každou minutu, i když je prohlížeč zavřený. Počítač a server musí běžet.

## Dodavatelé a ARES
V Nastavení → Dodavatelé přidejte svoji firmu a vyplňte její účet. Vyhledávání podle názvu nebo osmimístného IČO načte z ARES název, sídlo, IČO a DIČ; účet, kontakty a další údaje doplníte a uložíte u dané firmy. Jednoho dodavatele lze označit jako výchozího. Nové faktury potom automaticky předvyplní jeho údaje i účet, přičemž každá již vystavená faktura si uchová svůj původní snímek údajů.

## Vlastní účet v lokálním Saldu
Přihlášení lze dočasně vypnout nastavením `ACCOUNTS_ENABLED=false` v `.env`. Aplikace se pak otevře přímo v jednom místním pracovním prostoru. Pro oddělené účty nastavte `ACCOUNTS_ENABLED=true` a pokračujte konfigurací Supabase níže.

V Supabase vytvořte projekt. V Authentication povolte poskytovatele Email, registrace a potvrzení e-mailu. V URL Configuration nastavte Site URL na adresu místního Salda (obvykle http://127.0.0.1:4173). V dialogu Connect najdete Project URL a v Settings → API Keys veřejný publishable key. Do souboru .env vedle Spustit-Saldo.cmd zapište adresu jako SUPABASE_URL a veřejný klíč jako SUPABASE_PUBLISHABLE_KEY. Použijte klíč začínající sb_publishable_. Pro registraci členů mimo tým projektu nastavte v Supabase vlastní SMTP pro doručování potvrzení.

Po restartu vyplňte e-mail a heslo, klikněte na Vytvořit účet, potvrďte odkaz v poště a zvolte Přihlásit se. Každý účet má vlastní faktury a připojení Gmailu. Faktury se ukládají v místní databázi tohoto počítače. Původní evidence je vedená pod původním lokálním profilem. Přihlášení platí nejvýše hodinu a ukončí se také restartem serveru. Po vypršení se přihlaste znovu.

## Gmail
1. V Google Cloud vyberte projekt, zapněte Gmail API a nastavte obrazovku souhlasu a testovací uživatele, pokud aplikaci provozujete v testovacím režimu.
2. Vytvořte OAuth klienta typu Web application. Přidejte přesnou redirect URI z Nastavení → Nastavení integrací. Při výchozím portu je to http://127.0.0.1:4173/oauth/callback. Pokud aplikace používá jiný port, zkopírujte adresu z jejího nastavení.
3. Lokálně zkopírujte .env.example do .env a nastavte GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET a TOKEN_KEY. Poslední je 32 náhodných bajtů v Base64. Vygenerujete ho v soukromém terminálu příkazem `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Na hostingu použijte serverová tajemství. Změna TOKEN_KEY vyžaduje nové připojení schránek.
4. Restartujte server, v Nastavení zvolte Připojit Gmail a potvrďte oprávnění ke čtení a odeslání e-mailu u Googlu. Pro veřejnou aplikaci může Google při používání omezených rozsahů vyžadovat ověření. Testovací režim může omezit platnost refresh tokenu.
5. Vyberte složky, interval a případné povolené adresy. První kontrola projde posledních 30 dní, následující navazují na poslední dokončenou kontrolu s krátkým překryvem. Každá dávka zpracuje až 10 zpráv. Postup po stránkách i označení původní zprávy se ukládají. Archivní zprávy mimo první období se nezpracovávají.

Google dokumentace: https://developers.google.com/identity/protocols/oauth2/web-server a https://developers.google.com/workspace/gmail/api/auth/scopes.

## Pravidla úhrady a audit
Automatika je zpočátku vypnuta. Pro její zapnutí přidejte konkrétní adresu banky nebo platebního procesoru mezi důvěryhodné a aktivujte automatické označování. Zpráva musí potvrzovat příjem platby, mít doménově odpovídající ověřený podpis DKIM podle Gmailu, jedinou shodu čísla faktury a souhlasný VS, pokud je uveden, přesnou částku v Kč a použitelné datum platby. Přílohy, výsledek jazykového modelu, rozporné identifikátory a více možných přiřazení vyžadují kontrolu. Skóre shody je vysvětlitelné pravidlové skóre, nikoli statisticky kalibrovaná pravděpodobnost.
Centrum plateb nabízí zdrojový e-mail, rozpoznané údaje a důvod. Ruční přiřazení potvrzuje plnou úhradu vybrané faktury. Historie zaznamenává původní a nový stav, zdroj, důvod a čas. Vrácení je transakční a odmítne přepsat pozdější změnu. Zprávy s objednávkami, upomínkami a vratkami jsou evidenční nálezy. Nezvyšují příjem. Výchozí upozornění jsou uvnitř aplikace pod zvonkem.

## Asistent a analýza dokumentů
Vestavěný český asistent vyřizuje podporované dotazy nad skutečnou evidencí i bez externího klíče. Částky počítá aplikace. Pro širší porozumění dotazům a rozšířenou extrakci nastavte OPENAI_API_KEY a případně OPENAI_MODEL (výchozí gpt-4.1-mini). Pak v Nastavení výslovně povolte rozšířenou analýzu. Ta při neúplném dokladu předává službě OpenAI předmět, text zprávy a případnou první PDF přílohu do 3 MB. Používá Responses API se store=false, strukturovanými výstupy a bez nástrojů. Model nemá přístup k databázi ani k zápisu. Bez tohoto nastavení se rozpoznávají textové údaje pravidly a evidují názvy příloh. Do databáze se nezapisují těla zpráv ani soubory PDF. Odpojení odvolá přístup a odstraní šifrovaný obnovovací token. Evidence a audit zůstanou dostupné.

## Podklady pro účetní
Ve Statistikách otevřete Podklady pro účetní, vyberte měsíc nebo čtvrtletí a nejdříve si zobrazte náhled. Přehled uvádí DPH po sazbách a seznam vystavených dokladů s DUZP, odběratelem, IČO, sazbou DPH a celkovou částkou. Tlačítko Odeslat účetní e‑mailem odešle stejný souhrn ručně z připojeného Gmailu; nikdy se neodesílá automaticky. U existujícího připojení Gmailu jej po aktualizaci jednou odpojte a znovu připojte, aby Google udělil také oprávnění k odesílání. Přehled je účetní podklad, ne elektronické podání kontrolního hlášení na finanční úřad.

## Hostovaná aplikace
`npm run build` vytvoří samostatný Worker ES modul a schéma D1 ve složce dist. Hosting musí připojit D1 jako DB, použít migrace ze složky drizzle v pořadí uvedeném v drizzle/meta/_journal.json a zajistit důvěryhodnou identitu před každým požadavkem. ChatGPT Sites dodává identitu oai-authenticated-user-id. Při vlastním hostingu musí autentizační proxy předávanou hlavičku vždy zahodit a nahradit identitou ověřeného uživatele. Worker nevystavujte přímo internetu s klientem ovladatelnou hlavičkou identity.

Ve veřejné aplikaci si návštěvník vytvoří vlastní účet Saldo pomocí e-mailu a hesla. Supabase ověří e-mail a aplikace podle ověřeného účtu odděluje faktury, doklady, nastavení a připojení Gmailu. Pro nasazení nastavte SUPABASE_URL a SUPABASE_PUBLISHABLE_KEY, v Supabase povolte registraci s potvrzením e-mailu, nastavte odesílání přes SMTP a přidejte veřejnou adresu Salda do povolených adres přesměrování.

Pro bezobslužné kontroly v hostovaném provozu připojte minutový Cron Trigger k exportu scheduled, nebo použijte chráněný plánovač zasílající každou minutu POST /jobs/scan s Authorization: Bearer <JOB_SECRET>. Hodnotu JOB_SECRET nastavte pouze na serveru a v plánovači. U soukromého Sites musí mít plánovač zvlášť také servisní přístup k danému webu. Uložený interval určuje, zda kontrola konkrétní schránky proběhne. Bez aktivního spouštěče funguje ruční kontrola.

## Ověření a zdrojové soubory
```
npm test
npm run build
node scripts/validate-artifact.mjs
```
worker/core.js obsahuje účetní operace, worker/gmail.js OAuth a párování, worker/assistant.js zpracování dotazů a strukturovaných nálezů. web/ obsahuje uživatelské rozhraní. Produkční sestavení neobsahuje lokální server ani testovací doklady.
Pro ověření číselným kódem v projektu Supabase zapněte **Confirm email**, připojte odesílatele v **Authentication → Emails → SMTP Settings** a do šablony **Confirm sign up** vložte obsah souboru `supabase/templates/confirmation.html`. Předmět může být „Ověřovací kód pro Saldo“. Pak při registraci zadejte kód v aplikaci. Pokud zpráva nedorazí, použijte **Poslat nový kód**.
