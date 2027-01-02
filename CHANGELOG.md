# Changelog

Vad Flyttapp har fått, en post per funktion, nyast först. En funktion är något en medlem nu kan göra eller se, eller en regel som ändrar hur appen beter sig, inte en commit. Posten skrivs i funktionens egen pull request, och appen visar den under Vi > Nyheter. Hur en post skrivs står i `docs/agents/changelog.md`.

Datumen är dagen funktionen kom till main.

## 2027-01-02 — Added — Vad flytten kostar

Se en summa för hela flytten, och vem av er som ska betala vem.

Öppna den från flyttplanen. Hyran och depositionen ur annonsen, dagarna med dubbel hyra och priserna på listan Köpa är redan med, och resten skriver ni själva. Saknas något står det vad. Säger ni vem som har betalat räknar appen ut vad ni är skyldiga varandra, och vad en vän ska få tillbaka. Bara ni i hushållet ser det.

Spec: 7.19, 8, 10.

## 2027-01-02 — Added — Dela minnena från flytten

Gör en sida med bilderna från flytten och skicka länken till dem som hjälpte till.

Under Minnen från flytten väljer ni bilder och vilken som ska ligga överst, och skriver en hälsning. Bilderna kommer i den ordning de togs, med några siffror från lådorna ni bockade av. Adressen, datumet och era namn står inte där, och länken slutar fungera efter 30 dagar. Under Medhjälpare finns också ett färdigt tack att skicka till vännerna.

Spec: 7.19, 8, 10.

## 2027-01-02 — Added — Bilder från vännerna som hjälpte er att flytta

Från första flyttdagen kan vännerna skicka sina bilder till er på samma länk som inbjudan.

Ni tittar på dem under Minnen från flytten, sparar dem ni vill behålla och lägger till egna. Det ni inte sparar tas bort 30 dagar efter flytten. Bara ert hushåll ser bilderna, och platsen där de togs följer inte med. Vill ni inte ha bilder stänger ni av det under Det vännerna ser.

Spec: 7.4, 7.19, 8, 10.

## 2027-01-02 — Added — Vädret när ni flyttar

Ni och vännerna ser SMHI:s prognos för varje del av flytten, från ungefär tio dagar innan.

Den står under Medhjälpare, på länken till vännerna och på sidan Flyttdagen, för de timmar ni har valt. Blir det stor risk för regn, snö, halka eller hård vind får ni en notis två dagar innan. Då finns också ett färdigt meddelande att skicka till vännerna.

Spec: 7.4, 7.19, 8, 9, 10.

## 2027-01-02 — Added — Se vilka vänner som är här, och vem som blir sen

Under Flyttdagen kan ni bocka av vännerna när de kommer, och den som blir sen kan säga det på er länk.

Den som hjälper till ser först vad som är på gång, med adressen och vägen dit. Blir någon sen räcker ett tryck, och ni får båda en notis med den nya tiden. Ni kan också klistra in en länk från Google Maps, så ser vännerna var bilen är.

Spec: 7.19, 8, 10.

## 2027-01-01 — Added — Foton visar vad som är fel på planritningen

AI kan jämföra planritningen med foton av bostaden och föreslå fönster, dörrar och balkonger som saknas eller sitter fel.

Öppna Rätta ritningen och tryck på Jämför med foton. Välj annonsens foton eller era egna från visningen. Ni får ett förslag i taget, med fotot bredvid, och svarar ja eller nej eller justerar själva. Inget ändras innan ni säger ja. Era egna foton skickas bara när ni väljer dem, och appen sparar inget om dem.

Spec: 7.21, 8, 9, 10.

## 2027-01-01 — Added — Vännerna säger vad de kan ta med

Under Medhjälpare kan ni fråga vännerna om bil, verktyg och mat, och se vem som tar med vad.

Den som har tackat ja svarar på allt i samma formulär på er länk. Ni kan också välja saker från listan Att köpa som en vän kan ta med i stället, och då står det vem som gör det. Frågar ni om mat får ni en färdig beställning att kopiera. Det som ingen tar med finns i ett färdigt meddelande att skicka.

## 2027-01-01 — Added — Uppgifter som vännerna kan ta på sig

Under Medhjälpare kan ni skriva vad som ska göras i varje del av flytten, och vännerna väljer själva vad de tar.

Skriv till exempel "Köra" eller "Bära tungt" och hur många som behövs, eller lägg till ett förslag med ett tryck. Den som har tackat ja ser uppgifterna i sitt svar och kan ta en eller lämna tillbaka den. Ni kan också själva välja vem som gör vad. Ni får veta vem som har tagit en uppgift i samma notis som svaren, och på sidan för flyttdagen står vem som gör vad. För dem som redan har svarat finns ett färdigt meddelande med det som är kvar.

Spec: 7.19, 8, 10.

## 2027-01-01 — Added — Rätta hela planritningen på ett ställe

Rum, fönster, dörrar och balkong rättas nu tillsammans, och ni kan lägga till en balkong som saknas.

Under Rätta ritningen trycker ni på det som är fel och drar det rätt, och sparar allt med en knapp. Lägg till balkong ställer en balkong utanför dörren ut, och ni drar den till rätt vägg eller väljer väggen i en lista. Slutar ritningen precis vid väggen blir det tomt papper runt den, så att balkongen får plats. Flyttar ni en vägg följer fönstren i den med. Även ändringar av rum går att ångra.

Spec: 7.21.

## 2027-01-01 — Added — Flyttdagen på en skärm

Flyttdagens tider, adresser och telefonnummer finns på en sida, som också öppnas utan täckning.

Det som gäller just nu står överst i stor text, med knappar för att ringa, öppna kartan och bocka av. Förbered sidan från Flytten: skriv när ni får nycklarna, när ni börjar bära och vem ni ska kunna ringa. Portkoderna sparas bara i din telefon och skickas aldrig. Öppna sidan en gång på varje telefon kvällen innan, så finns den där även utan täckning. Uppgifter i flyttplanen kan nu också ha ett klockslag.

Spec: 7.19, 8, 10.

## 2027-01-01 — Fixed — Inget försvinner när du har blivit utloggad

Det du bockar av, skriver eller fotar sparas i telefonen om du har blivit utloggad, och skickas när du har loggat in igen.

Förut kunde det se sparat ut men försvinna. Det gäller flyttlådorna, listorna, besiktningen och visningen.

Spec: 7.15, 7.19.

## 2027-01-01 — Fixed — Qasa och Boio är pausade

Appen hämtar inga nya bostäder från Qasa och Boio just nu, och säger det där ni väljer källor.

Bostäder ni redan har därifrån ligger kvar, men de uppdateras inte. Kolla annonsen innan ni hör av er. Hyresvärdarnas egna sidor läses som förut, och bostäder ni hittar själva kan ni lägga till.

Spec: 5, 7.1, 7.10, 7.22. Page: /search/areas.

## 2027-01-01 — Added — Färdiga meddelanden till vännerna som hjälper till

Under Medhjälpare finns meddelanden till vännerna som ni kan ändra och skicka i er gruppchatt.

Det finns en inbjudan, en text när något har ändrats eller ställts in, en när adresserna visas och en påminnelse. Gatuadresserna är med bara om ni kryssar för det, och kvällen innan får ni en notis om att påminnelsen är klar att skicka. Flyttar ni något till en annan dag frågar sidan vännerna om den nya dagen passar, och de räknas inte förrän de har svarat. Vännerna kan också lägga in det de kommer till i sin egen kalender. Knapparna för att kopiera bara länken finns nu under Hantera länkar.

Spec: 7.4, 7.19, 8.

## 2027-01-01 — Added — Lägg till och lämna över uppgifter snabbare

Skriv en uppgift överst i flyttplanen på Flytten och tryck på Enter, så är den tillagd.

Skriver du en dag, som "ring elbolaget på fredag", föreslås den som datum. Ger du den andra en uppgift får den en notis, och flera uppgifter i rad blir en enda. En uppgift du har fått kan du göra gemensam igen med ett tryck. Planen visar hur många uppgifter var och en har kvar, och vem som gjorde de klara.

Spec: 7.19, 7.4, 8.

## 2027-01-01 — Added — Håll reda på vem ni ska ringa om flytten

Ni kan spara telefonnummer på uppgifterna i flyttplanen, och se vem ni väntar på svar från.

Lägg till vem ni ska ringa på en uppgift på Flytten, och tryck efter samtalet på hur det gick. Båda ser vem som ringde. Väntar ni på svar får ni en påminnelse när det är dags att höra av sig igen. Under Att ringa står alla som är kvar. Numren raderas 90 dagar efter flytten.

Spec: 7.19, 7.7, 8, 10.

## 2027-01-01 — Added — Det här kan appen

En sida under Vi visar vad appen kan, från första sökningen till inflyttningen.

Tryck på en rad för att öppna den. Det som gäller en bostad öppnas på den av era bostäder som har kommit längst. Har ni skrivit på för ett hem står flytten först.

Sidan ersätter Visa introduktionen igen, som låg under Konto.

Page: /us/features

Spec: 7.13.

## 2027-01-01 — Added — Vänner kan hjälpa till en del av tiden

Den som bara kan en del av tiden kan säga det i inbjudan, och alla ser vad som är tungt innan de svarar.

Vännen fyller i från och till vid det de kommer till. Under Medhjälpare ser ni hur många som är på plats vid olika tider, och när ni behöver fler. Där väljer ni också vad som är tungt, bland möblerna som följer med eller med egna ord. Det står överst i inbjudan, tillsammans med trappor utan hiss.

Spec: 7.19, 8, 10.

## 2027-01-01 — Added — Välj vad vännerna ser i inbjudan

Ni väljer själva när tider och gatuadresser visas för vännerna som hjälper er att flytta.

Skriv gatuadress och parkering på det ni behöver hjälp med under Medhjälpare. Under Det vännerna ser väljer ni sedan om det ska visas nu, en tid före flytten eller inte alls. Från början visas adressen en vecka före, bara för dem som har tackat ja, och ni får en notis när det händer. Ni kan också välja om vännerna ska se vilka som kommer och hur länge svaren sparas. På samma sida ser ni inbjudan så som vännerna ser den.

Spec: 7.19, 8, 10.

## 2027-01-01 — Added — Bestäm vad som händer med varje möbel

Ni kan säga vilka möbler som följer med i flytten, och vilka ni säljer, ger bort eller slänger.

Välj vid varje möbel under Vi > Era möbler, och tryck på Resten följer med när ni är klara. Det ni ska bli av med hamnar på listan Bli av med, och visas inte längre på ritningarna. Ångrar ni er står möbeln kvar på sin plats. Ni kan också lägga till en möbel ni inte har än och prova den på ritningen. Den hamnar på listan Köpa.

Spec: 7.19, 7.21, 8. Page: /us/furniture.

## 2027-01-01 — Improved — Introduktionen passar den som redan hittat bostad

Den som är ny i appen säger först om ni letar bostad eller redan har hittat en.

Har ni hittat en skriver ni adressen och inflyttningsdagen, och kommer direkt till flyttplanen. Letar ni får ni också svara på om andrahand går bra.

Den som bjuds in slipper frågorna om önskemål när ni redan har bostäder på gång, och kommer direkt dit ni är.

Spec: 7.1, 7.13.

## 2027-01-01 — Added — Bjud in vänner till flytten

Ni kan skicka en länk där vännerna svarar vad de kan hjälpa till med.

Öppna Medhjälpare på Flytten och skriv vad ni behöver hjälp med, med dag och tid. Vännerna svarar utan konto och ser hur många som kommer, men inte vilka. Ni ser vem som kommer, vem som inte kan och hur många som fattas. Den som svarar på telefon lägger ni till själva. Gatuadressen står inte på sidan, så den skickar ni själva.

Spec: 7.19, 8, 10.

## 2027-01-01 — Improved — Bostadens sida visar vad den mer kan svara på

En bostads sida säger nu vad den mer kan svara på, och vad ni behöver lägga in för det.

Har ni inte lagt in era möbler än står det på en bostad med planlösning att ni kan göra det och se om de får plats. Har ni ingen egen plats står det att ni kan lägga till jobbet eller en annan plats och se restiden. När det är gjort visar raden svaret i stället.

Platser har blivit kortare. När ni har lagt till en plats frågar sidan om restiden ska räknas i din poäng, och du svarar med ett tryck.

Spec: 7.2, 7.8. Page: /search/places.

## 2027-01-01 — Added — Lista över vem som behöver er nya adress

Bland listorna för flytten kan ni nu hålla reda på vilka ni ska meddela er nya adress, och vilka som redan vet.

Öppna Listor på Flytten och välj Meddela. Där står vilka som får veta genom Skatteverket, så att ni slipper höra av er till dem. Förslagen läggs till med ett tryck, och har ni var sin arbetsgivare frågar appen vems det gäller. Skriv hela adressen en gång, så finns den hos er båda, i ett färdigt meddelande att skicka till vänner och familj.

Spec: 7.19, 8.

## 2027-01-01 — Added — Betyg när bara en var på visningen

Den som missade en visning kan se den andras betyg utan att sätta ett eget.

Tryck på Jag var inte med i betygskortet på bostadens sida. Då visas den andras betyg, med namn, också i På gång och när ni jämför bostäder. Var du med ändå går det att ta tillbaka. När en av er har satt betyg får den andra en notis, utan siffrorna. Har båda varit med ser ni som förut varandras betyg först när båda har satt sitt.

Spec: 7.15, 7.4. Page: /ongoing.

## 2027-01-01 — Improved — Närmare till knappen som skickar brevet

Under brevet till hyresvärden står nu knapparna som kopierar och skickar det före Underlaget som PDF.

Raden Er ansökan visar hur många anteckningar ni har, i stället för början av den senaste. Historik säger vad som hände senast, utan att du öppnar den.

Spec: 7.2, 7.6.

## 2027-01-01 — Added — Gemensamma listor för flytten

Ni kan skriva upp vad ni ska köpa och vad ni ska bli av med, i samma lista i båda telefonerna.

Listor är en egen rad på Flytten. Skriv en sak i taget, och säg om ni vill när den behövs, högsta pris, rum, länk och vem som köper den. Det som inte ska följa med kan ni sälja, ge bort eller slänga, och till det ni säljer kan ni kopiera en annonstext.

Ni ser vem som har bockat av vad, vad som är kvar att köpa för och vad ni har sålt för. Det ni bockar av utan täckning sparas när anslutningen är tillbaka.

Spec: 7.19, 8, 10.

## 2027-01-01 — Improved — Mjukare ljus i 3D

I 3D-vyn kommer ljuset nu in genom fönstren när ni är inne i ett rum.

Golven glänser lite, och det finns mjuka skuggor i hörnen och under möblerna. Rummen har också fått golvlister.

Spec: 7.21.

## 2027-01-01 — Improved — Gå genom hemmet i 3D

När du byter rum i 3D går du genom dörren i stället för att hoppa dit.

Tryck på golvet för att gå dit, eller på en vägg för att titta dit. Du kan också dra i bilden för att se dig om. På datorn kan du också gå med piltangenterna eller W, A, S och D.

Överst står vilket rum du är i, och namn med en pil visar åt vilket håll nästa rum ligger. Väggar stoppar dig, men möbler gör det inte.

Spec: 7.21.

## 2027-01-01 — Added — Fråga varandra om en bostad

Du kan fråga den andra i hushållet vad den tycker om en bostad, och svaret ges med ett tryck.

Tryck på Mer och sedan Fråga på bostadens sida. Frågan följer var ni är: om ni vill se bostaden, gå vidare efter visningen eller tacka ja till ett erbjudande. Den som får frågan får en notis och ser den i På gång, och bostadens sida visar vad ni båda tycker. Ett svar ändrar inget annat, och en fråga går att ta tillbaka.

Spec: 7.3, 7.4, 7.15. Page: /ongoing.

## 2027-01-01 — Improved — Färre saker att fälla ut på en bostads sida

På en bostads sida ligger inget längre gömt tre steg ner.

Skriv med AI, Öppna i e-post och vad bokstäverna på planlösningen betyder syns direkt när du öppnar raden de hör till. Justera är en knapp under kostnaderna. Vem som måste säga ja till en andrahandsuthyrning står nu först under Regler för andrahand.

Spec: 7.2, 7.3.

## 2027-01-01 — Added — Förslag på bostadsköer att gå med i

Under Vi > Köer ser ni nu vilka hyresvärdar i era områden som har en kö som någon av er inte står i.

Varje förslag har en länk till sidan där man går med. Tryck på Jag har gått med för att notera kön med dagens datum, eller på Inte intresserad för att slippa se den. Appen föreslår bara köer där vi har läst hyresvärdens egna regler.

Vet appen inte hur ofta en kö måste förnyas står det nu vid kön, så att ni kan fylla i det och få en påminnelse. Råkar ni trycka på Jag har förnyat kan ni ångra det.

Spec: 7.14. Page: /search/queues.

## 2027-01-01 — Added — Se den verkliga utsikten i 3D

Inne i ett rum i 3D kan ni nu se husen, gatorna, träden och vattnet som finns utanför fönstren på riktigt.

Öppna Utsikten under 3D-vyn och välj hur många trappor upp bostaden ligger. Saknas något annat, som var norr är på ritningen, säger appen det. Tills allt är känt visas den påhittade utsikten som förut.

Utsikten är ungefärlig: grå hus har gissad höjd och träd kan saknas. Titta själva på plats innan ni bestämmer er.

Spec: 7.21.

## 2027-01-01 — Improved — Hela fönster i 3D

I 3D-vyn syns nu hela fönstren, med karm, fönsterbräda och himmel och träd utanför.

Ovanifrån står väggarna längst bort i full höjd, så att ni ser var fönstren sitter. De byter plats när ni vrider på hemmet, så att inget rum skyms. Inne i rummen finns det också ett tak.

Utsikten är påhittad och likadan för alla bostäder, och det står på bilden. Ytterdörren är stängd, eftersom appen inte vet vad som finns utanför.

Spec: 7.21.

## 2027-01-01 — Improved — Flyttplanen ligger på Flytten, och du kan avsluta sökandet när kontraktet är skrivet

På Flytten ser ni nu de närmaste uppgifterna och bockar av dem där, och Visa alla visar resten på samma sida.

Den egna sidan Flyttplan är borta, men gamla notiser och länkar leder rätt. När ett kontrakt är skrivet frågar Flytten om du har slutat leta bostad. Svarar du ja får du inga fler notiser om nya bostäder, och bara Flytten och Vi är kvar som flikar. Hitta och På gång ligger då överst under Vi, och Leta igen tar tillbaka allt. Ni svarar var för sig.

Spec: 7.19, 9.

## 2027-01-01 — Added — Se vad som saknas innan ni söker

På en bostad ni inte har sökt än står nu vilka papper som saknas eller är för gamla, och vems de är.

Öppna Er ansökan och sedan Innan ni söker. Ett tryck på ett papper leder dit ni bockar av det eller skriver ett nytt datum. Ni kan söka ändå, appen stoppar er aldrig.

Spec: 7.2, 7.5.

## 2027-01-01 — Added — Berätta att ni har en borgensman

Under Vi > Om er kan ni säga att ni har en borgensman, alltså någon som lovar att betala hyran om ni inte kan.

Hyresvärden ser det bara om ni väljer att ta med det i underlaget. Appen frågar aldrig vem det är. Lämnar någon av er hushållet får ni svara igen.

Spec: 7.5. Page: /finances.

## 2027-01-01 — Added — Påminnelse om att följa upp en ansökan

En vecka efter att ni har sökt en bostad frågar appen om hyresvärden har svarat.

På bostadens sida kan ni skriva igen med ett kort färdigt brev, säga vad ni fick för svar eller vänta lite till. Sidan säger vilken dag appen frågar igen och vem av er som valde att vänta. Har du kopierat brevet frågar den först om du skickade det, så att ni inte skriver två gånger.

Du väljer själv antalet dagar, eller stänger av notisen, under Vi > Notiser. Bostäder som går efter kötid frågar appen inte om.

Spec: 7.7, 7.6, 7.3. Page: /settings.

## 2027-01-01 — Improved — Mindre text och fler ikoner

Korten i Hitta och raderna på en bostads sida är kortare, och raderna under Vi och Flytten och på bostadens sida har fått ikoner.

På korten står nu bara de datum som avgör: när bostaden är ledig och sista dagen att söka. Inkomsten jämfört med hyran, vad ni bör fråga om, när annonsen publicerades och var den finns står på bostadens sida.

Spec: 7.2, 9. Page: /us.

## 2027-01-01 — Added — Rätta fönster, dörrar och balkong på planlösningen

Saknas ett fönster eller sitter balkongen på fel sida kan ni nu rätta planlösningen, och 3D-vyn följer med.

Under Rätta ritningen lägger ni till, flyttar och tar bort fönster och dörrar. När ni flyttar balkongen följer dörren och fönstren mot den med. Ritningen visar det ni har rättat i blått och kryssar över det som inte stämmer. Är hela ritningen spegelvänd mot hemmet vänder ni den med ett tryck, och möblerna och måtten vänds också. Appen säger också till om ett fönster på ritningen inte kunde placeras i 3D.

Spec: 7.21.

## 2027-01-01 — Improved — Appen är lättare att gå runt i på telefonen

Sveper du tillbaka på en iPhone kommer du nu dit pilen leder, aldrig till en annan flik.

Trycker du på den öppna fliken kommer du tillbaka till listan, på samma ställe som förut. En bostad som tar tid att hämta visar genast adress, hyra och rum, och går den inte att hämta kan du försöka igen utan att tappa din plats i listan. Har din iPhone stängt appen i bakgrunden öppnas den där du var, om det är samma dag och högst tre timmar sedan.

Lägg till annons kommer nu upp nerifrån och stängs med Avbryt, och appen säger att utkastet är sparat. Kartan är större och slutar ovanför flikarna, så att alla knappar syns.

Spec: 7.8, 9.

## 2027-01-01 — Fixed — Husnyckeln syns medan appen startar på iPhone

Öppnar du appen från hemskärmen på en iPhone ser du husnyckeln tills första sidan har kommit, i stället för en tom färg.

Du behöver inte ta bort appen och lägga till den igen. Efter den här uppdateringen syns nyckeln från och med andra gången du öppnar appen. Kommer sidan genast hoppar appen över nyckeln.

## 2027-01-01 — Improved — Du ser när AI arbetar

När AI läser en planritning går ett ljus fram och tillbaka över ritningen, så att du ser att något händer.

Överallt där AI hjälper till finns nu samma tecken, två små stjärnor. De blinkar medan AI arbetar och står stilla vid det som AI har gjort. Tar det längre tid än vanligt säger appen det. Du kan fortsätta med annat under tiden.

Spec: 9.

## 2027-01-01 — Improved — På gång säger mer om varje bostad

Under Att göra ser ni nu hyra, rum och poäng för bostäder med en sista ansökningsdag, och markerar dem som sökta med ett tryck.

Ett erbjudande har en egen stämpel från första dagen. Gå vidare eller tacka nej leder alltid till just den frågan, även om du inte har satt betyg. Under Väntar på svar står hur länge sedan ni sökte och om annonsen är borta, och efter två veckor utan svar kan ni skriva igen eller säga att det inte blev något. När inget har bråttom påminner sidan om sparade bostäder som ni inte har sökt. Har ni sett fler än tre bostäder väljer ni själva vilka ni jämför.

Spec: 7.3.

## 2027-01-01 — Improved — Vi säger mer om hur det står till

Raderna under Vi säger vem som har papper kvar, vilken kö som ska förnyas och hur många länkar som är öppna.

Köerna gäller nu er båda, och står med namn när de är den andras. Har du en kö som skulle ha förnyats får fliken Vi en prick. Nyheter ligger överst så länge det finns något oläst, och Hushåll har flyttat upp till era möbler, platser och köer. Att notiser är av på en enhet är inte längre rött, om de kommer fram på en annan.

Spec: 7.14, 9. Page: /us.

## 2027-01-01 — Improved — Enklare att packa, bocka av och packa upp

Flyttlådorna visar nu det ni behöver just då, från första lådan till den sista.

När ni packar väljer ni rummet en gång, och nästa låda får samma rum. På flyttdagen leder Flytten till lådorna med ett tryck. Listan visar bara det som är kvar, och ni kan skriva lådans nummer längst ner för att bocka av den.

När ni packar upp visas en låda i taget, med nästa låda så fort ni är klara. Skärmen hålls tänd under tiden, och skannern har en knapp för lampan om telefonen tillåter det.

Spec: 7.19.

## 2027-01-01 — Added — Fliken Flytten när kontraktet är skrivet

När en bostad har status Kontrakt skrivet får appen en egen flik för flytten, först i raden.

Överst står hur långt det är till inflyttningen och vad som är härnäst, och du markerar det som klart direkt där. Under det finns flyttplanen, flyttlådorna, möbleringen och bostaden, och från inflyttningsdagen även besiktningen, med hur det står till på varje rad. Fliken får en prick tills du har öppnat den, och när du har något att göra i dag eller är sen med något. En dag med en uppgift öppnas appen där en gång. Den finns kvar i 90 dagar efter flytten, och flyttplanen visas därför inte längre på På gång.

Spec: 7.19.

## 2027-01-01 — Added — Länk till dem som hjälper er flytta

De som bär skriver lådans nummer i sin telefon och ser vilket rum den ska till, utan konto.

Tryck på Länk till hjälpare längst ner på sidan med flyttlådor, eller under Flytten när flytten närmar sig, välj språk och hur länge länken ska gälla, och skicka den. Hjälparen ser också en enkel skiss över rummen, om ni har en planritning, med ytterdörren om ni har pekat ut den, och var varje möbel ska stå, och kan skanna etiketterna med telefonens kamera. Sidan håller sig uppdaterad om ni ändrar något, och går att öppna igen även utan täckning.

Vad som ligger i lådorna, adressen, era namn och datum visas aldrig. Länken slutar gälla av sig själv, och ni kan stänga av den eller förlänga den om flytten skjuts upp.

Spec: 7.19.

## 2027-01-01 — Improved — Hitta visar det viktigaste först

Hyra, rum och storlek står nu direkt under adressen på varje bostad, och listan börjar högre upp på telefonen.

Tryck på Stänger snart för att se bostäderna vars sista ansökningsdag är inom en vecka. Under Filter och vikter kan du sätta högsta hyra, minst antal rum och minsta storlek, och i ordningen finns Billigast först. En bostad med fler eller färre rum än du söker säger det. Sökningen förstår också 2:a och 9k.

Spec: 7.2. Page: /.

## 2026-12-31 — Added — Packa upp rum för rum

När lådorna är i nya hemmet ser ni vilka som är kvar att packa upp, i den ordning ni behöver dem.

Tryck på Packa upp på sidan med flyttlådor: lådor märkta Öppna först står överst, och varje låda blir Uppackad eller ställs I förråd. Skanna en etikett, så ser du rummet och vad som ligger i lådan. På lådans egen sida kan ni skriva om något gått sönder eller säga att den är bortskänkt.

Från två dagar före flytten går sidan att öppna även utan täckning. Flyttplanen får en uppgift för de sista lådorna, med en enda påminnelse en månad efter flytten.

Spec: 7.19.

## 2026-12-31 — Added — Bocka av flyttlådorna, och etiketter som alla förstår

På flyttdagen bockar ni av varje låda när den bärs ut och när den är inne, så att ni ser direkt om någon saknas.

Säg om du är i gamla eller nya hemmet och tryck på lådan, eller skanna etiketterna en efter en med Skanna. Ni ser varandras bockar, och utan täckning skickas de senare. Möblerna som följer med bockas av på samma sätt, och det finns en lista att skriva ut. På etiketterna och på skyltar till dörrarna står nu en stor bokstav för rummet och färgen på tejpen ni valt, så att den som hjälper till vet vart lådan ska utan telefon. Varje låda får två etiketter, och ni kan skriva ut tomma innan ni börjar packa.

Spec: 7.19.

## 2026-12-31 — Added — Välj vad som visas när ni delar en bostad

Ta med era egna foton och anteckningar på sidan som andra får se, och välj bort det ni inte vill visa från annonsen.

Öppna Mer på bostadens sida, tryck på Dela och sedan på Välj vad sidan visar. Där bockar ni för varje foto och varje anteckning som ska vara med, och skriver en hälsning om ni vill. Inget eget visas förrän ni har valt det, och det ni lägger till senare kommer inte med av sig självt. Den som redan har länken ser ändringen direkt.

Spec: 7.3.

## 2026-12-31 — Added — Dela en bostad med vem som helst

Skicka en länk till en bostad, så kan den som får den läsa om bostaden utan att ha ett konto.

Öppna Mer på bostadens sida, tryck på Dela och välj Länk för andra. Sidan visar bilder och uppgifter från annonsen, men aldrig era poäng, anteckningar, betyg eller er ekonomi. Med Se sidan ser du den innan du skickar länken. Länken gäller i 30 dagar. Under Delade länkar kan ni skriva en hälsning som visas överst på sidan, se när den har öppnats och stänga av länken.

Spec: 7.3.

## 2026-12-31 — Added — Jämför två planlösningar med era möbler

Se två bostäders ritningar i samma skala, med era möbler där ni har ställt dem, även förstorade.

Välj bostäderna på På gång, tryck på Jämför och sedan på Jämför planlösningarna. Knappen finns när minst två av dem har en ritning med rum och skala. Under ritningarna står golvet som blir kvar med alla era möbler, och varje rums mått. Möblerna flyttar ni på varje bostads egen sida. Alla mått är ungefärliga.

Spec: 7.21, 7.3. Page: /ongoing.

## 2026-12-31 — Improved — En enklare sida för möbleringen

Sidan där ni provar era möbler visar nu en bild och en knapp, och resten ligger i några få rader under.

Allt som rättar ritningen finns på ett ställe, Rätta ritningen: rummen, måtten, skalan, färgerna och norr. Era möbler har fått en egen sida under Vi, eftersom de är desamma för alla bostäder. Nya möbler ställer ni ut själva på ritningen, en i taget eller alla på en gång, under Möbler här. Tryck på en möbel för att vrida, flytta eller ta undan den, och ångra om det blev fel. I 3D visas solen när ni öppnar raden Solen.

Spec: 7.21. Page: /us/furniture.

## 2026-12-31 — Improved — Visningen i fyra steg

Checklistan för visningen har nu fyra korta steg: titta, fråga, mät och betygsätt.

Du ser ett steg i taget och kan byta när du vill, så ni kan ta var sitt. Du kan skriva och fota på varje punkt redan före visningen, och välja Finns inte när bostaden till exempel saknar parkering. Knapparna för kamera och anteckning finns alltid längst ner, och att mäta är valfritt. I sista steget ser du det ni noterade och sätter betyg. När ni båda har betygsatt ser ni varandras betyg och kan bestämma om ni vill gå vidare.

Spec: 7.15.

## 2026-12-31 — Improved — Tre flikar: Hitta, På gång och Vi

Appen har nu tre flikar: Hitta för nya bostäder, På gång för dem ni har sparat eller sökt, och Vi för allt om er.

På gång visar överst vad ni behöver göra, till exempel svara på ett erbjudande, förbereda en visning eller söka före sista dagen. Är något på dagens datum öppnas appen där, en gång om dagen. Sparade bostäder visar sina poäng, och i Hitta finns bara bostäder som ni inte har sparat, sökt eller dolt. Era önskemål och sökområden når ni med Ändra högst upp i Hitta. Platser, köer, ekonomi och inställningar ligger under Vi, och gamla länkar fungerar som förut.

Spec: 7.3, 9. Page: /ongoing.

## 2026-12-31 — Improved — En enklare sida för varje bostad

Sidan för en bostad visar nu nästa steg för just det läge ni är i, och högst sex rader under det.

När ni har ansökt ligger nästa steg i rutan Nu, högst upp: klistra in svaret, förbered visningen, betygsätt eller svara på erbjudandet. Efter en visning finns ett kort brev färdigt om ni vill gå vidare. En röd rad visas bara när något är värt att titta på, till exempel en järnväg nära. Allt som fanns förut finns kvar inne i raderna. Dela, Dölj och länken till annonsen ligger under Mer.

Spec: 7.2. Page: /.

## 2026-12-31 — Added — Numrerade flyttlådor med etiketter

Numrera flyttlådorna i flyttplanen, skriv vad som ligger i dem och skriv ut etiketter att tejpa på.

Tryck på Ny låda, så får den nästa nummer direkt, även utan täckning. Välj rum, märk den som ömtålig, tung eller öppna först, och ta bilder på innehållet. Sök på vattenkokaren, så ser ni vilken låda den ligger i. Tar ni bort en låda av misstag kan ni ångra i tio sekunder. På etiketten står aldrig vad lådan innehåller, men mobilkameran öppnar lådan i appen med koden.

Spec: 7.19.

## 2026-12-31 — Added — Mät på visningen

Skriv in rummens riktiga mått på visningen, så rättas ritningen och 3D efter dem.

Det räcker med en lång vägg för att hela hemmets skala ska bli rätt. Under Mät på visningssidan ser ni vad som är bäst att mäta först, och varje rum har en egen bit av ritningen med pilar för bredd och längd. Skiljer sig ett mått mycket från ritningen frågar appen om det stämmer innan det används. Uppskattningen i listan följer också måtten, och mäter ni dörrarna vet appen säkrare om möblerna går in. Allt sparas även om mottagningen är dålig, och tar ni bort ett mått blir ritningen som förut.

Spec: 7.15, 7.21. Page: /.

## 2026-12-31 — Added — Förslag på hur ni kan möblera ett rum

Välj ett rum och era möbler, så visar appen två eller tre sätt att ställa dem.

Knappen Föreslå möblering finns vid planlösningen, under Passar våra möbler. Appen lämnar plats att gå, öppna dörrar och komma åt sängen. Titta på varje förslag, med vad som är bra och mindre bra, på ritningen eller i 3D. Inget flyttas förrän ni väljer Använd, och ni kan ångra allt på en gång. Finns det inte plats säger appen vilken möbel som är i vägen.

Spec: 7.21. Page: /.

## 2026-12-31 — Added — Går möbeln in genom dörren?

Se om soffan ser ut att gå att bära in, från ytterdörren till rummet där den ska stå.

Välj en möbel på ritningen och tryck på "Går den in?". Vägen ritas ut, och ni ser hur möbeln behöver bäras eller varför det tar stopp. Skriv in dörrarnas bredd och möbelns höjd när ni har mätt, så räknas svaret om, och i listan över möblerna ser ni vilka som kan bli svåra. Trapphus, hiss och port finns inte på ritningen, så dem behöver ni mäta själva.

Spec: 7.21. Page: /.

## 2026-12-31 — Added — Skriv ut möbleringen till flyttdagen

Skriv ut ritningen med era möbler, så ser alla som bär var allt ska stå.

Varje möbel har ett nummer på ritningen, och samma nummer i en lista per rum med en ruta att kryssa i. Möbler som inte är placerade står sist. Ni kan också skriva ut en skylt till varje dörr, som visar var i rummet möblerna ska stå. Knapparna finns sist på sidan Passar våra möbler? och i flyttplanen, som får en egen uppgift en vecka före flytten.

Spec: 7.21, 7.19. Page: /.

## 2026-12-31 — Added — Dela hemmet i 3D

Skicka en länk så att familj och vänner kan gå runt i hemmet i 3D, utan konto.

Välj "Dela 3D-vyn" när ni ser hemmet i 3D. Skriv gärna en hälsning, så att mottagaren vet vem länken är från. Ni ser först vad mottagaren får se: rummen, färgerna och era möbler, med namn och ungefärliga mått. Adress, hyra, anteckningar och foton visas aldrig. Länken visar hemmet som det är just nu, slutar gälla efter så många dagar som ni väljer och kan återkallas när som helst.

Spec: 7.21. Page: /.

## 2026-12-31 — Added — Se i listan om möblerna ser ut att få plats

Bostäder med planlösning visar nu en uppskattning av om era möbler får plats, innan ni bokar en visning.

På bostaden i listan står det till exempel "Möblerna ser ut att få plats" eller "Trångt för: Soffa". Under Filter och vikter kan ni visa bara de bostäder där allt ser ut att få plats. Möbler som inte ska med i flytten markerar ni under Era möbler. Uppskattningen kan vara fel åt båda håll, så prova på ritningen och mät på visningen. AI läser planlösningen i förväg för bostäder som ni har sparat eller som passar er bra.

Spec: 7.21. Page: /.

## 2026-12-31 — Improved — 3D-vyn liknar det riktiga hemmet

När ni öppnar ett hem i 3D får golv, väggar och kök nu material och färger efter annonsens foton.

AI tittar på fotona och läser av till exempel ekgolv, vitt kakel och mörk bänkskiva. Färgerna är ungefärliga, och rum som inte syns på något foto är grå. Blir något fel väljer ni Rätta golv och väggar. Där finns färdiga färger, och ni kan låta två rum byta utseende om AI har blandat ihop dem. Era egna foton skickas inte till AI.

Spec: 7.21. Page: /.

## 2026-12-31 — Added — Se solen i 3D

Se när solen når varje rum och balkongen, i mars, juni och december.

Välj "Visa solen" när ni ser hemmet i 3D och dra i tiden, så ser ni hur ljuset faller in genom fönstren. AI läser av fönstren och norrpilen på ritningen. Saknas pilen, eller är den fel, ställer ni in norr själva. Appen vet inte om hus eller träd skymmer, så tiderna är den mesta sol ni kan få.

Spec: 7.21. Page: /.

## 2026-12-31 — Added — En startsida för nya besökare

Den som öppnar Flyttapp utan att vara inloggad möts nu av en sida som visar vad appen gör.

Besökaren fyller i ort, rum och hyra och ser påhittade bostäder få poäng direkt. Svaren följer med när kontot skapas, så att de inte behöver skrivas igen. Ni som är inloggade kommer till era bostäder som vanligt, och den installerade appen öppnar inloggningen.

Spec: 7.22.

## 2026-12-30 — Added — Garderoberna syns i 3D

Inbyggda garderober står nu på sin plats när ni ser hemmet i 3D.

AI läser av var garderoberna finns på ritningen och vilket rum de öppnas mot. Planlösningar som redan är lästa läses en gång till när ni öppnar sidan, och rum och skala som ni har sett ligger kvar. AI kan missa en garderob, så kontrollera på visningen.

Spec: 7.21. Page: /.

## 2026-12-30 — Fixed — Rummen i 3D hänger ihop

Hemmet i 3D har inte längre tomma glipor där det finns garderober eller en hall med hörn.

Garderober mellan två rum och delar av en hall som inte är rak hör nu till ett av rummen, så att golv och dörrar möts. Det gäller även planlösningar som redan är lästa. På ritningen är rummen som förut, och ni kan fortfarande rätta dem.

Spec: 7.21. Page: /.

## 2026-12-30 — Added — Se era möbler på ett foto av rummet

Bredvid ritningen och 3D finns nu Foto, där era möbler ritas i rätt storlek på en bild av rummet.

Välj ett eget foto från visningen eller ett ur annonsen, svara på vilket rum och vilken vägg det visar och markera väggens fyra hörn, ett i taget. Hela väggen behöver synas, från golv till tak. Tryck på en möbel för att vrida den, eller på Förstora för att se bilden i stort. Möblerna får enkla former, och de ritas ovanpå det som redan står i rummet. Möblerna ritas på er egen enhet, utan AI.

Spec: 7.21. Page: /.

## 2026-12-30 — Added — Göm möbler som redan är ritade på planlösningen

Möbler som redan är ritade på en planlösning göms nu, så att de inte stör när ni ställer ut era egna.

AI letar upp dem och appen täcker dem med golvets färg. Väggar, dörrar, kök och badrum är kvar. Blir något fel väljer ni Rätta vad som göms, och ni kan när som helst visa möblerna igen. Finns ingen AI kan ni markera möblerna själva.

Spec: 7.21. Page: /.

## 2026-12-30 — Added — Se hemmet i 3D med era möbler

När ni ställer ut möbler på en planlösning kan ni nu välja 3D och se hemmet med möblerna på plats.

Se det ovanifrån, eller tryck på ett rums namn för att gå in och titta er omkring. Väggarna kommer från rummen på ritningen, så rätta rummen om något ser fel ut. Fönster visas inte, och möblernas form och höjd är gissade efter namnet.

Spec: 7.21. Page: /.

## 2026-12-30 — Fixed — Se varför möblerna inte syns på ritningen

När ni lägger till möbler innan ritningens skala är sparad säger appen nu att skalan behövs först.

Möblerna ritas i rätt storlek, och därför syns de först när skalan är sparad. Till skalan tar er direkt dit. Texten om att en möbel är tillagd ligger inte heller längre över rubriken.

Spec: 7.21. Page: /.

## 2026-12-30 — Added — Ställ ut möbler även på planlösningar i PDF

Planlösningar som är PDF-filer visas nu direkt i appen, bland bilderna och under Planlösning.

Ni kan också ställa ut era möbler på dem, precis som på andra ritningar. Bostaden är ofta liten på en PDF-sida, så ”Förstora ritningen” visar nu rummen så stora som får plats.

Spec: 7.2, 7.21. Page: /.

## 2026-12-30 — Added — Se hur långt det är till väggarna

Välj en möbel på planlösningen, så visar appen ungefär hur många centimeter det är till rummets väggar.

Flera likadana möbler, till exempel fyra stolar, går att lägga till på en gång med Antal. Ritningen och knapparna syns nu samtidigt, på datorn bredvid varandra. Tar ni undan en möbel går det att ångra, och appen varnar om skalan inte verkar stämma med bostaden.

Spec: 7.21. Page: /.

## 2026-12-30 — Fixed — Flytta möbler och rum utan att dra

Nu går det att flytta möbler, rum och linjen på ritningen även utan att dra.

Välj det som ska flyttas och använd pilarna under ritningen. Ni kan också välja Flytta med ett tryck och sedan trycka där det ska vara. När ni rättar rummen går det att bläddra på sidan även med fingret på ett rum, och appen frågar innan rättade rum som inte är sparade försvinner.

Spec: 7.21. Page: /.

## 2026-12-30 — Fixed — Fler bostäder får en plats på kartan

Bostäder i hus med flera nummer, som 18–20, kan nu hittas på kartan även när annonsen bara säger 20.

Adresser som inte hittades tidigare slås upp en gång till. Några gator saknar husnummer på kartan, och då kan den som är admin nu lägga in rätt plats.

Spec: 5, 7.8. Page: /.

## 2026-12-30 — Added — AI läser av skalan och rummen på ritningen

AI letar nu upp skalan på ritningen när ni ska ställa ut möbler, så att ni bara behöver kontrollera och spara.

Det sker när ni öppnar Passar våra möbler? första gången. Rummens ungefärliga mått visas också på ritningen. Ser ett rum fel ut väljer ni Rätta rummen och drar i hörnen. Bara ritningen skickas till AI-tjänsten Anthropic, en gång per ritning.

Spec: 7.21. Page: /.

## 2026-12-29 — Fixed — Fler bilder från hyresvärdarna

Bostäder från Thule, Stångåstaden och Balder visar nu alla bilder i annonsen, upp till 20, och inte bara de tre första.

Bostäder från Simrishamns Bostäder, som oftast saknade bild, får nu annonsens huvudbild. Från Thule hämtas även planlösningen. Bostäder ni redan har i flödet fylls på under de närmaste timmarna.

Spec: 5, 7.2. Page: /.

## 2026-12-29 — Added — Passar våra möbler?

Nu kan ni ställa ut era egna möbler på en bostads planlösning och se om de får plats.

Öppna raden Planlösning på bostadens sida och välj Passar våra möbler? Första gången visar ni hur stor ritningen är: dra en linje längs skalan och skriv hur lång den är. Möblerna sparas en gång och går att prova i alla bostäder. Det fungerar på ritningar som är bilder, inte på PDF:er.

Spec: 7.21. Page: /.

## 2026-12-29 — Improved — Välj först: ett foto på er båda eller ett var

När du lägger till foto i underlaget väljer du nu först om det ska vara ett foto på er båda eller ett var.

Valet finns under Ekonomi > Ansökan > Lägg till foto och ersätter rutan "Fotot visar oss båda". Båda sorterna sparas, så ni kan byta fram och tillbaka. När ni har ändrat något står det också om ändringen syns på länkar ni redan har skapat.

Spec: 7.5. Page: /finances/summary.

## 2026-12-29 — Added — Planlösningar och fler bilder

Nu ser ni bostadens planlösning i appen när annonsen har en, och fler bilder inifrån.

Ritningen ligger sist bland bilderna och under raden Planlösning på bostadens sida. Är den en PDF öppnas den i ett eget fönster. Planlösningar kommer från Qasa, MKB och Simrishamns Bostäder. Från MKB och HKM hämtas nu alla bilder, inte bara de första. Bostäder ni redan har i flödet fylls på under de närmaste timmarna.

Spec: 5, 7.2. Page: /.

## 2026-12-29 — Added — Ett foto på er båda

Är ni båda på samma bild räcker det nu med ett foto i underlaget.

Lägg in fotot på en av er under Ekonomi > Ansökan och kryssa i "Fotot visar oss båda". Hyresvärden ser det då en gång, större och med bådas namn, i PDF:en och på länken. Har den andra redan ett eget foto ligger det kvar men visas inte, och det kommer tillbaka om ni tar bort krysset.

Spec: 7.5. Page: /finances/summary.

## 2026-12-29 — Added — Foto på er i underlaget

Nu kan ni lägga till ett foto på var och en av er, som hyresvärden ser i PDF:en och på länken.

Välj foto under Ekonomi > Ansökan > Lägg till foto. Fotot är frivilligt och visas bredvid namnet. Har ni redan sparat en egen standard för underlaget trycker ni på Spara som standard efteråt, så följer fotot med även när ni laddar ner underlaget från en bostad. Länkar ni redan har skickat visar inget foto. Tar ni bort fotot försvinner det genast överallt.

Spec: 7.5. Page: /finances/summary.

## 2026-12-29 — Added — Bostäder från Thule Fastigheter

Nu kan ni få Thule Fastigheters lediga lägenheter direkt i flödet, med text och bilder.

Thule hyr ut i Simrishamn, Växjö, Alvesta, Göteborg, Skövde och Lilla Edet. Där är Thule förvalt när ni lägger till en ny ort. Har ni redan ett område slår ni på det under Sökning > Områden. Hyran är den som Thule annonserar. Ibland ingår en rabatt de första åren, och då står det i bostadens beskrivning.

Spec: 5, 7.10. Page: /search/areas.

## 2026-12-24 — Added — Fyll i hyresvärdens formulär från iPhone

En genväg på din iPhone fyller i hyresvärdens eget ansökningsformulär med era uppgifter.

Du lägger till den under Ekonomi > Ansökan > Fyll i formulär. Öppna sedan formuläret, tryck på Dela och välj Flyttapp. Du kontrollerar och skickar själv, och personnummer, skulder och samtycken fylls aldrig i. Adress, nuvarande hyresvärd och kontaktpersoner skriver ni under Om er.

Spec: 7.20. Page: /finances/summary.

## 2026-12-24 — Improved — Försiktigare och tydligare varningstecken

Har en bostad varningstecken är ert underlag inte med i brevet förrän ni lägger till det, och bostaden får inte märket ”Bra matchning”.

Raden börjar med det viktigaste, säger varför varje tecken spelar roll och vad ni gör om ni redan har betalat, och därifrån kan ni fråga om visning eller dölja bostaden. Det ni har kollat står kvar med vem och när, och appen frågar innan en flagga tas bort. Flödet nämner tecknet, och jämförelsen visar varje bostads tecken. Stämpeln är lättare att träffa med tummen, och med skärmläsare hör ni vad som hände. Har appen inte letat efter tecken i annonsen säger raden det.

Spec: 7.9.

## 2026-12-24 — Added — Se gatan i Street View

Nu kan du se dig om på gatan utanför en bostad med Googles Street View.

Öppna Karta på bostadens sida och tryck på Se gatan i Street View under kartan. I flödets karta finns samma länk på den valda bostadens kort, under Visa mer. Länken finns för bostäder som har ett läge på kartan. Google har inte bilder från alla gator, och då blir sidan svart. Bilderna kan vara några år gamla.

Spec: 7.8.

## 2026-12-24 — Added — Be om bevis för andrahandsuthyrningen

Vid andrahand ser ni i kollen vem som måste säga ja till uthyrningen och kan be uthyraren om bevis.

Tryck på Be om bevis så står frågan i meddelandet till uthyraren. Säger annonsen att uthyrningen redan är godkänd citeras den, men be ändå om det skriftligt. Appen sparar inget bevis och bedömer inte om det gäller.

Spec: 7.3, 7.6.

## 2026-12-24 — Added — Kolla innan ni betalar eller skriver på

Under en sparad bostad ser ni vad ni har kollat och vad som återstår innan ni betalar eller skriver på.

Har ni sökt står raden vid statusen, och får ni ett erbjudande syns antalet även på nyckellappen. Ett varningstecken som ni inte har tittat på håller det steget öppet, och har appen inte letat efter tecken står det så. Ni kryssar i att ni har sett bostaden, kollat vem som hyr ut och läst ett skriftligt kontrakt, och vid andra hand att den får hyras ut. Kryssen delas i hushållet, med vem som satte dem och när. Appen säger aldrig att en bostad är trygg, och råder er att inte betala något före visning och kontrakt.

Spec: 7.3.

## 2026-12-24 — Added — AI hittar fler varningstecken

Appen läser nu också annonsen med AI, så att den kan varna även när bedragaren skriver på ett annat sätt eller på ett annat språk.

Den säger till om inget nämns om visning eller om man bara får höra av sig via mejl eller chatt, men bara när det också finns ett annat varningstecken. Varje tecken visas med annonsens egna ord och märks ”Hittat av AI”. Ni tar bort det på samma sätt som de andra.

Spec: 7.9, 7.2.

## 2026-12-24 — Added — Bostäder från Stena Fastigheter

Nu kan ni få bostäderna som Stena Fastigheter hyr ut på sina egna sidor direkt i flödet.

De går till den som söker först, så här lönar det sig att vara snabb. Just nu finns de i Landskrona, Nacka och Malmö. Där är Stena förvalt när ni lägger till en ny ort. Har ni redan ett område slår ni på det under Sökning > Områden. Bilderna ser ni i Stenas egen annons.

Spec: 5, 7.10. Page: /search/areas.

## 2026-12-24 — Added — Varningstecken på bluffannonser

Appen varnar nu när en annons ber om sådant bedragare brukar be om, som pengar före visningen eller nycklar med post.

Den varnar också när betalningen ska ske på ett osäkert sätt, eller när värden inte kan träffas eller visa bostaden.

Bostaden får en etikett i flödet och på sin sida, med annonsens egna ord och vad ni bör göra. Varningen syns också innan ni skriver till hyresvärden och i notisen. Har ni kollat och det är okej tar ni bort den, och ni kan själva flagga en bostad som verkar fel. Bostäder direkt från hyresvärdar varnas inte av sig själva, och en varning betyder inte att annonsen är en bluff.

Spec: 7.9, 7.2, 7.4.

## 2026-12-24 — Added — Bostäder från Balder

Nu kan ni få Balders lediga hyresrätter direkt i flödet.

Balder hyr ut i ett fyrtiotal kommuner, bland annat i Stockholms län, Göteborg, Norrköping och Västerås. Balder är förvalt när ni lägger till en ort där de hyr ut. Har ni redan ett område slår ni på Balder under Sökning > Områden. Ni får bostäderna i er egen kommun, och för att söka dem behöver ni stå i Balders egen bostadskö, som är gratis. På bostadens sida står vad Balder kräver, till exempel en inkomst på minst tre gånger hyran före skatt.

Spec: 5, 7.10. Page: /search/areas.

## 2026-12-24 — Added — Bostäder från Telge, Sollentunahem och Sveafastigheter

Nu kan ni få bostäderna från Telge Bostäder i Södertälje, Sollentunahem i Sollentuna och Sveafastigheter direkt i flödet.

De är förvalda när ni lägger till en ort där de hyr ut. Har ni redan ett område slår ni på dem under Sökning > Områden. Sveafastigheter hyr ut i ett femtiotal kommuner i hela landet, och ni får bostäderna i er egen. Till deras bostäder anmäler man sig via HomeQ.

Spec: 5, 7.10. Page: /search/areas.

## 2026-12-24 — Added — Bostäder från Bostadsförmedlingen i Stockholm

Söker ni i Stockholms län kan ni nu få bostäderna från Bostadsförmedlingen i Stockholm direkt i flödet.

Den är förvald när ni lägger till en ort i länet. Har ni redan ett område där slår ni på den under Sökning > Områden. Ni får bostäderna i ortens kommun, med hyra, storlek, läge och sista dag att anmäla intresse. Student-, ungdoms- och seniorbostäder är inte med. För att anmäla er behöver ni stå i deras kö.

Spec: 5, 7.10. Page: /search/areas.

## 2026-12-24 — Added — Se bostäderna i kameran

Tryck på Kamera på kartan, håll upp telefonen och se åt vilket håll bostäderna omkring dig ligger.

Varje bostad inom 1 km får en skylt med poäng, adress och avstånd, och en pil visar åt vilket håll du ska vrida dig när ingen syns. Tryck på en skylt för att se mer och få vägen dit. Skyltarna visar riktningen, inte exakt vilket hus, och sitter de fel drar du dem i sidled. Bilden och din plats lämnar aldrig telefonen.

Spec: 7.8.

## 2026-12-23 — Improved — Svara på ett erbjudande

Sista svarsdagen syns nu direkt vid stämpeln, och högst upp bland bostäderna så länge erbjudandet väntar.

Säger ni nej, eller skriver kontrakt, visar appen hyresvärdens regel först och sparar när ni bekräftar. Påminnelserna om svarsdagen kommer klockan 9 i stället för sent på kvällen. Bostadens huvudknapp är Svara på erbjudandet.

Spec: 7.3, 7.7. PR: #290.

## 2026-12-23 — Improved — Tydligare anmälan för köbostäder

Före knappen Anmäl intresse står nu vems konto ni ska logga in med, eller att ni först behöver ställa er i kön.

Svarar ni Inte än sparas bostaden, så att ni blir påminda före sista dagen. Ni kan också svara att båda anmälde sig. Frågan finns kvar även i flödet tills ni svarat. Efter sista dagen går det inte längre att anmäla, och statusen heter Anmäld i stället för Sökt.

Spec: 7.3, 7.14.

## 2026-12-23 — Added — Sista dag att svara på ett erbjudande

När ni får ett erbjudande kan ni nu ange sista dagen att svara, så påminns ni båda innan den går ut.

Dagen väljs tillsammans med statusen Erbjuden och kan ändras efteråt. Klistrar ni in hyresvärdens svar föreslår appen dagen som står där. Den syns på bostaden och under Sparade, där erbjudandet med närmast svarsdag kommer först. För Simrishamns Bostäder står det också vad ett uteblivet svar kan kosta och vad ett påskrivet kontrakt gör med er köplats, med länk till reglerna.

Spec: 7.3, 7.7. PR: #276.

## 2026-12-23 — Fixed — Bostäder ni följer försvinner inte ur Sparade

Bostäder ni har sparat eller sökt ligger nu kvar under Sparade även när annonsen har tagits bort hos källan.

På bostaden står det när annonsen togs bort. Förut försvann bostaden därifrån, ofta innan hyresvärden hann erbjuda den.

Spec: 7.3. PR: #276.

## 2026-12-23 — Added — Besiktningen som PDF till hyresvärden

Ladda ner besiktningen som en PDF, på svenska eller engelska, och skicka den till hyresvärden.

Den har rummen med anteckningar och bilder, mätarställningar, antal nycklar och fel som ni hittat senare. Det finns också en kort text att klistra in i mejlet. Ni skickar den själva, och det står i den att det är er egen anteckning.

Spec: 7.19.

## 2026-12-23 — Improved — Anmäl intresse på köbostäder

En bostad som fördelas efter kötid har nu knappen Anmäl intresse, som öppnar annonsen hos hyresvärden.

Står båda i hyresvärdens kö visar bostaden vem som har väntat längst. Efteråt frågar appen om ni anmälde er och vems köplats ni använde. Svaret sätter status Sökt och går att ändra eller ångra. Brevet och PDF:en finns kvar längre ner. Hur ny annonsen är räknas inte längre in i poängen för de här bostäderna.

Spec: 6, 7.3, 7.14.

## 2026-12-23 — Added — Hur bostaden hyrs ut

Varje bostad visar nu om den går efter kötid, hyrs ut i andra hand eller om det inte är känt.

Etiketten i flödet säger det kort, och på bostadens sida förklarar raden Hur den hyrs ut vad det betyder. För Simrishamns Bostäder, MKB och Stångåstaden finns en länk till köns regler. För andra hyresvärdar säger appen att den inte vet, och gissar aldrig från annonstexten. Poängen ändras inte.

Spec: 7.2, 7.10, 5.

## 2026-12-23 — Added — Välj om andrahand räknas

Du kan nu välja bort bostäder i andrahand, helt eller när uthyrningen är för kort för dig.

Under Sökning > Önskemål svarar du Ja, alla, Nej eller Bara om minst ett visst antal månader. En bostad som valet utesluter visas inte i din lista och ger dig varken notis eller plats i sammanfattningen, medan den andra i hushållet har sitt eget val. Bostäder ni har sparat ligger kvar. En annons som inte anger kontraktstyp, eller inget slutdatum, räknas alltid. Listan och bostadens sida visar när en andrahandsbostad hyrs ut och hur många månader det är, eller att slutdatumet saknas.

Spec: 6, 7.4. PR: #271. Page: /search.

## 2026-12-23 — Added — Ta bort ett läge som inte stämmer

Har appen uppskattat en bostads läge från adressen och det hamnat fel kan du ta bort läget under kartan på bostadens sida.

Då försvinner läget, restiderna och Om området för den bostaden, och det uppskattas inte igen. Ångrar du dig väljer du Ta tillbaka läget. Ger källan senare ett eget läge används det.

Spec: 5, 7.8.

## 2026-12-23 — Added — Dela en lista med bostäder

Välj bostäder under Sparade och skicka dem som en länk till någon utanför hushållet, till exempel en förälder eller vän.

Tryck på Dela lista när ni har valt. Ni ser bostäderna så som mottagaren får dem innan länken skapas, och den som får länken behöver inget konto.

Sidan visar adress, bild, hyra, rum, storlek, inflyttningsdag och länk till annonsen, på svenska eller engelska. Poäng, anteckningar, status, betyg, egna foton, restider och ekonomi visas aldrig. Länken gäller i 14 dagar om ni inte väljer annat (högst 90), kan återkallas, och ni ser när den har öppnats.

Spec: 7.3. Page: /shortlists.

## 2026-12-23 — Added — Besiktning när ni flyttar in

När ni har skrivit kontrakt kan ni gå igenom nya bostaden rum för rum och skriva upp skadorna som fanns från början.

För varje rum säger ni om det är bra eller har fel, skriver en anteckning och fotar. Mätarställningar och antal nycklar får plats, och fel som ni hittar senare får sitt eget datum. Ni delar besiktningen, och det ni skriver finns kvar utan täckning. Öppna den från flyttplanen eller bostadens sida.

Spec: 7.19, 7.15, 8, 10.

## 2026-12-23 — Improved — Ekonomi klarar dålig täckning och glömmer inget

Tappar du nätet när du skapar eller återkallar en länk är sidan kvar, och appen säger vad som är osäkert.

Spara som standard finns nu där du väljer vad som visas, och listan över det som saknas tar med allt ni har valt att visa. På en bostad gör du en ny länk direkt i meddelandet när den gamla snart går ut. PDF:en har bostadens adress i filnamnet.

Spec: 7.5, 7.6. Page: /finances/summary.

## 2026-12-23 — Improved — Ansökan säger till om hyresvärden inte kan nå er

Saknar underlaget era kontaktuppgifter står det nu ovanför det, och du tar med dem med ett tryck.

En länk till underlaget kan du skicka direkt med telefonens delningsmeny. Underlaget erbjuder anställningsintyg och inkomstbevis efter en visning, inte före. På Om er räknas ett anställningsintyg som gammalt efter en månad, och id-handlingen räknas inte med, eftersom ni visar den först vid kontraktet. Du som är egen företagare får frågan sedan när. Nya mallar och engelsk text är hopfällda tills du behöver dem.

Spec: 7.5, 7.6. Page: /finances/summary.

## 2026-12-23 — Improved — Ekonomi är kortare och tydligare

Checklistan på Om er får plats på en rad per papper, och Ansökan säger vad som saknas i underlaget och var ni fyller i det.

Sparas inte en ändring säger appen det längst ner på skärmen, där du är, och du kan försöka igen. En ny mall som du inte har lagt till finns kvar när du kommer tillbaka, och fält som adress och hyra sätter du in med en knapp. Anställningsintyg står bara som Behövs inte nu när appen vet att det stämmer. Er presentation skriver ni nu direkt ovanför underlaget, och det ni skickar heter underlag överallt.

Spec: 7.5, 7.6. Page: /finances.

## 2026-12-23 — Improved — Ekonomi följer hur det går till att hyra

Checklistan Redo att söka säger nu vilka papper hyresvärdar brukar vilja se, även för pensionärer, studerande och egna företagare.

Lönebesked skickar ni när ni vet vem hyresvärden är, och id visar ni när kontraktet skrivs. Därför står id-handlingen inte längre bland det som ni erbjuder er att skicka i ansökan. Hushållsel räknas nu med 10 kr per m² i stället för 7, eftersom elnätet inte var med; ett eget värde ligger kvar. Säger en annons i andra hand inget om deposition står det att en kan tillkomma.

Spec: 7.2, 7.5. Page: /finances.

## 2026-12-23 — Added — Rätta en bostad du lagt till själv

Blev något fel i en bostad du lagt till själv rättar du det nu med Ändra uppgifter på bostadens sida.

Anteckningar, status och betyg finns kvar. Saknas hyra, rum eller storlek på lappen trycker du på rutan för att fylla i den.

Spec: 5.

## 2026-12-23 — Improved — Tydligare sida för varje bostad

Sista ansökningsdagen står nu först på bostadens lapp, och Spara och Skriv till hyresvärden är alltid framme i telefonen.

Frågorna till hyresvärden läggs till i ditt meddelande med ett tryck, även det som annonsen inte säger. Ett brev du har ändrat finns kvar på enheten i en vecka. Lappen säger också hur länge en bostad med slutdatum hyrs ut och när en visning saknar tid. Efter en visning frågar sidan om ni vill gå vidare.

Spec: 7.2, 7.3, 7.6, 7.15.

## 2026-12-23 — Improved — Tydligare lista och ångra status

Hittar en sökning inget säger listan nu om bostäder utanför dina gränser matchar, och visar dem med ett tryck.

Ändrar du status på en bostad i listan kan du ångra direkt. Varje bostad tar mindre plats med poängen överst, och Varför? börjar med vad som drar poängen upp och ner.

Under Sparade hoppar du direkt till visningar, ansökta och de ni inte har sökt än.

Spec: 7.2, 7.3. Page: /.

## 2026-12-23 — Improved — Se vilka bostäder som är bråttom

I listan står det nu Sök senast i morgon, eller hur många dagar det är kvar, när sista ansökningsdagen är inom en vecka.

Ligger dagen längre fram står den på raden med datum. Bostäder där det blev nej hamnar sist i listan, och Bra matchning står bara på nya bostäder när de bästa visas först.

Filtren ligger överst under Filter och vikter, och siffran på knappen visar hur många filter som är på. Stavar du en gata eller ort med en bokstav fel i sökningen hittar appen den ändå.

Hela bostaden får plats även med stor text, långa listor startar snabbare, och på en dator går snabbtangenterna att stänga av.

Spec: 7.2. Page: /.

## 2026-12-23 — Improved — Tydligare önskemål

Under Sökning > Önskemål står det nu vid varje gräns vad den gör, och hur många av era bostäder som visas med dina gränser.

Är ett fält fel sparas de andra ändå, och lämnar du sidan mitt i en ändring sparas den. Lägsta hyra heter nu Bra hyra: upp till den får en bostad full poäng för priset. Har inflyttningsdatumet passerat räknas det som så snart som möjligt.

Du kan skriva 11.000, 11 000 kr, 10 km eller 10 %, även när du fyller i Ekonomi. Förslaget från Beskriv med egna ord visar vad som ändras, från vad till vad, och går att ångra.

Spec: 7.1, 7.2. Page: /search.

## 2026-12-23 — Fixed — Knapparna täcker inte längre bostadens sida

I telefonen döljer knapparna längst ner inte längre den sista raden på en bostads sida.

När ni har ansökt försvinner de helt, så att du kan läsa i lugn och ro. Ändra status och Klistra in svaret finns kvar överst på sidan och under Er ansökan. Innan ni har ansökt följer Spara och Skriv till hyresvärden med som förut.

Spec: 9.

## 2026-12-22 — Improved — Fler bostäder på kartan

En bostad som kommer utan läge, oftast från Boio eller Stångåstaden, får nu ett läge som uppskattas från adressen.

Då syns den på kartan, får restider och avsnittet Om området, och avståndet räknas i poängen. Läget kan bli fel, så appen säger att det är uppskattat, och Öppna i kartappen söker på adressen. Visar sig bostaden ligga utanför din radie ligger den kvar i listan, stämplad För långt bort, men du får ingen notis om den. Hittas inte rätt gata och husnummer får bostaden inget läge, som förut.

Spec: 5, 7.8.

## 2026-12-22 — Fixed — Byt person under Ekonomi på datorn

Under Ekonomi > Om er visar flikarna med era namn nu en person i taget även på datorn, som de redan gör i telefonen.

Länken Fyll i nedan i checklistan öppnar också rätt person. Sparades något inte står det Inte sparat på personens flik, även när du har bytt till den andra.

Spec: 7.5. Page: /finances.

## 2026-12-22 — Added — Vad hyresgäster i kommunen betalar

Finns det för få liknande bostäder att jämföra hyran med visar bostaden nu SCB:s mittvärde för hyresgäster i kommunen per kvadratmeter.

Siffran kommer från SCB och är bara en grov hållpunkt: den gäller vad hyresgäster betalar i dag, inte vad nya annonser begär, och alla storlekar räknas ihop. Den säger inte om hyran är för hög eller för låg och påverkar inte poängen.

Spec: 7.2. PR: #263.

## 2026-12-22 — Improved — Inkomsten mot hyran, utan omdöme

Varje bostad visar hur många gånger hyran er inkomst är, i stället för att mäta alla bostäder mot samma regel.

På bostadens sida finns en ny rad, Vad hyresvärden kräver. För Simrishamns Bostäder och MKB står där vad de själva skriver, med en länk till reglerna. För andra säger appen att den inte vet, med en fråga ni kan ställa till hyresvärden innan ni söker. Har bara en av er fyllt i inkomst står det också. Inställningen Inkomst gånger hyran är borttagen.

Spec: 7.5, 7.2. PR: #262. Page: /.

## 2026-12-22 — Improved — Ekonomi på två sidor

Ekonomi har nu bara Om er och Ansökan, och uppskattningarna ändrar ni med Justera på en bostad.

Under Om er finns checklistan, arbete och inkomst, boendereferensen och hur många ni är, som förut låg under Inställningar > Hushåll. Presentationen, underlaget, delningslänkarna och mallarna ligger under Ansökan. Flytthjälp och övriga flyttkostnader räknas inte längre med i vad det kostar att flytta in. Sparande är valfritt, och en hyra över tre gånger-regeln kallas inte längre en inkomst som inte räcker.

Spec: 7.5, 7.2, 7.6. PR: #259. Page: /finances.

## 2026-12-22 — Added — Besked när uppkopplingen är långsam

Dröjer en sida mer än tio sekunder säger appen att det tar tid, i stället för att stå still utan ett ord.

Du kan trycka på Försök igen, men du behöver inte: sidan öppnas av sig själv när den kommer.

Spec: 9.

## 2026-12-22 — Fixed — Försök igen fungerar när du saknar uppkoppling

Öppnar du appen utan uppkoppling laddas sidan nu om när du trycker på Försök igen, och av sig själv när uppkopplingen är tillbaka.

Sidan visas också i det färgtema du har valt.

Spec: 9.

## 2026-12-22 — Added — En startbild när appen öppnas

Öppnar du Flyttapp från hemskärmen möts du av husnyckeln i stället för en vit sida medan appen startar.

På iPhone är bilden mörkare i mörkt läge. Har du redan appen på en iPhone fungerar den som förut, och du behöver inte göra något. Vill du ha startbilden tar du bort appen från hemskärmen och lägger till den igen. Se först till att allt du har skrivit eller fotat är sparat, för det som bara finns i telefonen försvinner, och logga sedan in och slå på notiser på nytt. På Android kommer startbilden av sig själv inom några dagar, och då försvinner strecket under nyckeln på appens ikon.

Spec: 9.

## 2026-12-22 — Improved — Flikarna visar vart du går

Byter du flik glider markeringen från den gamla fliken till den nya, och på telefonen glider sidorna med åt samma håll.

Det gäller flikarna i hela appen, också avdelningarna under Sökning, Ekonomi och Inställningar och valet mellan Alla, Sparade och Dolda. På telefonen rör sig flikens ikon till när du öppnar den: dörren svänger, plånboken öppnas och kugghjulet vrids ett hack. Har du valt minskad rörelse i telefonen står markeringen på plats direkt.

Spec: 9.

## 2026-12-22 — Added — Säg hur man når er, vilka som ska bo där och när ni kan flytta in

Underlaget till hyresvärden kan nu visa telefonnummer och e-post, hur många vuxna och barn som ska bo i bostaden och när ni vill flytta in.

Telefonnumret lägger du in under Inställningar > Konto, där du också väljer om din e-postadress ska synas. Antalet vuxna och barn ändrar ni under Inställningar > Hushåll. Inflyttningsdagen är den senaste av era önskade dagar och bostadens startdag. Kontaktuppgifterna väljer ni själva, medan antal och inflyttningsdag är med från början. Har ni sparat ett eget val eller skapat en delningslänk visar de samma saker som förut, och AI-utkastet får aldrig telefonnumret eller e-postadressen.

Spec: 7.5. PR: #256. Page: /finances/summary.

## 2026-12-22 — Added — Få veta när den andra skriver en anteckning

Skriver den andra en anteckning om en bostad får du en notis med början av texten.

Notisen öppnar bostaden vid den nya anteckningen. Anteckningar från en visning samlas till en notis. En borttagen anteckning kan du nu ångra. Anteckningar som appen skriver själv, som ett skickat meddelande eller ett svar från värden, ger ingen egen notis. Du kan stänga av det under Inställningar > Notiser.

Spec: 7.3, 7.4. Page: /settings.

## 2026-12-22 — Improved — Titta närmare på bilderna och dölj därifrån

Dubbeltryck på en bild, eller dra isär två fingrar, för att se den närmare.

En snabb knyck nedåt stänger bilden. En ny bostad kan du nu dölja direkt från bilderna, och ångra om du ändrar dig. En bild som inte gick att hämta kan du försöka hämta igen.

Spec: 7.2.

## 2026-12-22 — Improved — Bilder växer fram när du öppnar dem

Trycker du på en bild växer den från sin plats på sidan till helskärm, och går tillbaka dit när du stänger den.

Drar du bilden nedåt ser du sidan bakom, och släpper du åker bilden hem därifrån. Det gäller bostadens bilder, era bilder från en visning och bilden av en lapp du har fotat. Har du valt minskad rörelse i telefonen visas bilden direkt.

Spec: 7.2.

## 2026-12-22 — Improved — Dra i rutorna längst ned på telefonen

Rutorna som kommer upp nedifrån följer nu fingret: dra uppåt för att se mer och nedåt för att få undan dem.

Det gäller kartans rutor och Vikter och filter. En vald bostad visar mer under det du redan ser. Dra nedåt en gång till för att få undan en hög ruta. När knappen Stäng eller Klar tänds försvinner rutan om du släpper. Listan över de närmaste stänger du av med Stäng av.

Spec: 7.8, 7.2.

## 2026-12-22 — Added — Jämför hyran med liknande bostäder

På en bostad ser du nu om hyran per kvadratmeter är högre eller lägre än för liknande bostäder i samma kommun.

Raden finns under Kostnader och visar vad bostaden skulle kosta med mittvärdet och vilka liknande bostäder ni själva har. Skiljer hyran mycket står det även överst på bostaden, och är den ovanligt låg får du en varning. För andrahandsbostäder, och annonser utan angivet kontrakt, står det vilka hyresregler som gäller. Jämförelsen ändrar inte poängen.

Spec: 7.2. PR: #246.

## 2026-12-22 — Improved — Tydligare när du bjuder in någon

Går inbjudan inte iväg står det nu kvar vid personen tills ett mejl har skickats, och du kan dela länken själv.

Har för många mejl skickats den senaste timmen får du veta att du behöver vänta. Skrev du fel adress när du kom igång kan du dra tillbaka inbjudan direkt i det steget. Den som redan använder Flyttapp får en notis i appen när du lägger till hen. En gammal inloggningslänk leder nu till en sida där man får en ny.

Spec: 7.1. Page: /settings/household.

## 2026-12-22 — Fixed — Appen zoomar inte längre av misstag

I den installerade appen behåller sidorna sin storlek när du råkar nypa med två fingrar.

Foton i helskärm och kartan går fortfarande att förstora, och bilden av en lapp du har fotat öppnas nu också i helskärm. Texten i appen följer den textstorlek du har valt i telefonen, nu även på iPhone, upp till dubbel storlek. Öppnar du Flyttapp i webbläsaren kan du zooma som vanligt.

Spec: 9.

## 2026-12-22 — Added — Bjud in någon som redan har ett hushåll

Den du bjuder in kan nu gå med även om hen redan har ett eget hushåll, och svarar själv på frågan i appen.

Innan hen går med står det vad som händer med det gamla hushållet. En inbjuden som inte har loggat in än visas som väntande under Inställningar > Hushåll. Där kan du skicka mejlet igen eller dra tillbaka inbjudan.

Spec: 7.1. Page: /settings/household.

## 2026-12-22 — Improved — Glömt lösenordet och utloggning

Har du glömt lösenordet får du en länk från inloggningssidan som leder direkt till att välja ett nytt.

Loggar du ut gäller det nu bara enheten du använder, inte alla. Vill du logga ut överallt, till exempel om du har tappat telefonen, finns det under Inställningar > Konto.

Spec: 7.1. Page: /settings/account.

## 2026-12-22 — Fixed — Mejl till den som läggs till i hushållet

Lägger du till någon som har ett konto men aldrig har loggat in får hen nu ett mejl med en länk in i appen.

Förut kom hen med i hushållet utan att få veta det. Går mejlet inte att skicka säger appen till, så att du kan be hen logga in själv.

Spec: 7.1. Page: /settings/household.

## 2026-12-22 — Fixed — Om området hämtas igen

Det som finns nära en bostad, som mataffär, buss och skola, hämtas nu igen.

Kartservrarna som appen frågade låg nere samtidigt, så delen Om området blev tom och nya sökområden fick inga förvalda platser. Nu finns en server till att fråga. Bostäderna som saknar uppgifter fylls på några i timmen, eller när du öppnar dem.

Spec: 7.18, 7.8.

## 2026-12-22 — Added — Nära mig på kartan

Går du i ett kvarter kan kartan nu visa var du är och vilka lediga bostäder som ligger närmast.

Tryck på Nära mig på bostadskartan, så står bostäderna i ordning efter avstånd och var och en visar hur långt det är fågelvägen. Är det gångavstånd ser du ungefär hur lång tid det tar, och Visa vägen öppnar vägbeskrivningen. Kartan följer med medan du går och håller de närmaste bostäderna i bild. Ligger ingen nära säger appen hur långt det är till närmaste. Din plats stannar i telefonen eller datorn och skickas aldrig till appen.

Spec: 7.8. PR: #238. Page: /.

## 2026-12-22 — Added — Notis när en sparad bostad ändras

Du får en notis när en bostad ni har sparat får ny hyra eller nya datum, eller annonseras igen efter att ha varit borta.

Det gäller bostäder ni har sparat, sökt, ska se på eller har fått erbjudande om, och båda i hushållet får veta det. Notisen säger om inflyttningen eller, tills ni har sökt, sista dagen blev tidigare eller senare. På bostadens sida står det bredvid hyran och datumen vad som ändrats, med en länk till alla ändringar under Fakta. I listan är en bostad med sänkt hyra märkt i två veckor. Det räknas från och med nu, så äldre ändringar syns inte.

Spec: 7.2, 7.4, 7.7. PR: #237.

## 2026-12-22 — Improved — Klistra in en annons med ett tryck

När du lägger till en annons räcker det att kopiera inlägget och trycka på Klistra in, så läses texten direkt.

Klistra in en annan läser nästa inlägg som en ny bostad. Blev läsningen fel tar Ångra läsningen dig tillbaka, och det du själv har skrivit är kvar. Ett fält du har tömt förblir tomt, även om du läser texten igen. Är sista dagen före den första säger formuläret till direkt. Ett inlägg du delar till appen läses nu av AI utan att du trycker på något.

Spec: 5. Page: /listings/new.

## 2026-12-22 — Improved — Era platser syns på kartan

Platserna ni har lagt till, som jobbet eller skolan, syns nu tydligt på kartan med en symbol och sitt namn.

Välj en bostad och tryck på en plats för att se hur lång tid det tar dit. På mobilen tar den valda bostaden bara en liten del av kartan, och Visa mer ger allt om den. På datorn kan bostäderna bredvid kartan ordnas efter vilken som är närmast jobbet. Knappen Era platser listar dem och leder till att ändra dem. På en bostads egen karta syns de platser som ligger i närheten.

Spec: 7.8. PR: #233. Page: /search/places.

## 2026-12-22 — Improved — Sidor glider in och ut i mobilen

Öppnar du en bostad på mobilen glider sidan in från höger, och går du tillbaka glider den ut igen och visar sidan under.

Det gäller allt du öppnar, till exempel notiser och sökområden. Går du från en bostad till Ekonomi eller Sökning finns en pil tillbaka till bostaden. En bostad du har tryckt på är markerad tills den öppnas. Byter du flik tonar sidan bara över, för flikarna ligger bredvid varandra. Har du valt mindre rörelse i telefonens inställningar tonar alla sidor över utan att röra sig.

Spec: 9.

## 2026-12-22 — Improved — Lugnare sida för varje bostad

På en bostads sida ser du nu det som avgör direkt, och resten står som en rad var med svaret på.

Hyra, storlek, kontrakt, sista ansökningsdag och knapparna för att dölja, spara och skriva ryms på mobilens första skärm. Under dem säger varje rad det viktigaste, till exempel vad inflytten kostar, och trycker du på den öppnas detaljerna. Ansökan som PDF finns nu under Meddelande till hyresvärden.

När ni har sökt en bostad står er ansökan först, och knappen Klistra in svaret tar dig till hyresvärdens svar. Efter en visning sätter du betyg direkt med siffrorna 1 till 5.

Spec: 7.2, 7.5, 7.15.

## 2026-12-22 — Improved — Enklare att välja vilka notiser du får

Under Inställningar > Notiser väljer du nu rakt på sak: en notis per bostad, en sammanfattning om dagen eller båda.

Är notiserna av på telefonen slår du på dem direkt på sidan. Tysta timmar stänger du av med en ruta, och sammanfattningen skickas på en hel timme. Fält för tid och datum ryms i sina rutor på iPhone, i hela appen. Får en ändring inget svar säger sidan till, så att du kan försöka igen.

Spec: 7.4. Page: /settings.

## 2026-12-22 — Improved — Nyheter i korthet

Det du inte har läst ligger överst under Nyheter, och äldre nyheter är hopfällda så att sidan går snabbt att titta igenom.

Tryck på Läs mer för hela texten. Många nyheter har en länk till sidan de handlar om. Märket Oläst sitter kvar så länge appen är öppen, även om du tittar på något annat emellan.

Spec: 7.16.

## 2026-12-22 — Improved — Läst på en enhet, läst på alla

Öppnar du Nyheter på datorn försvinner pricken på Inställningar i mobilen också, och tvärtom.

Det du har läst följer ditt konto. Den du bor med har sin egen prick kvar tills hen själv har öppnat sidan.

Spec: 7.16.

## 2026-12-22 — Improved — Flikarna sitter längst ner i mobilen

På mobilen når du flikarna med tummen längst ner på skärmen, och raden högst upp är hälften så hög.

Högst upp står sidans namn, med en pil tillbaka när du har öppnat något. Pilen tar dig till sidan du kom från, på samma ställe, och varje flik öppnas där du lämnade den. Delarna under Sökning, Ekonomi och Inställningar ligger kvar högst upp när du bläddrar, och på en bostad följer Spara och Skriv till hyresvärden med. Plustecknet i Bostäder lägger till en annons, och ordningen väljer du bland vikter och filter. Logga ut finns under Inställningar > Konto.

Spec: 9.

## 2026-12-22 — Improved — Tydligare inställningar för notiser

Under Inställningar > Notiser ser du direkt om telefonen eller datorn du använder får notiser.

Är de av leder en länk dit du slår på dem. Längst ner står vad du också får notis om, till exempel köer som ska förnyas. Är något fel ifyllt sparas allt annat ändå, och sidan går att läsa med stor text.

Spec: 7.4. Page: /settings.

## 2026-12-22 — Improved — Notiser som stämmer i dag

Listan med notiser visar vad som gäller nu: rätt dag, bostadens gata och hur långt ni har kommit med den.

Sista ansökningsdagar och visningar som närmar sig ligger överst under Snart. Märket Ny sitter kvar tills du har öppnat notisen, i högst en vecka. Öppnar du en notis på telefonen räknas den som läst, vart den än leder. Från en bostad du öppnat i listan kommer du tillbaka till Notiser.

Spec: 7.4. Page: /notifications.

## 2026-12-22 — Added — Dela en bostad

Tryck på Dela på en bostads sida och skicka den i ett sms, ett mejl eller en annan app från telefonens egen delningsmeny.

Välj vem den ska till. Den du bor med får en länk som öppnar bostaden i Flyttapp, även om hen först måste logga in, och alla andra får länken till annonsen. Adress, ort, rum, storlek, hyra och sista ansökningsdag följer med som text, men aldrig poäng, anteckningar eller ekonomi. Saknar webbläsaren en delningsmeny kopieras texten och länken i stället.

Spec: 7.3.

## 2026-12-22 — Added — Notis när den andra bokar visning eller ändrar status

Få en notis när den andra i hushållet sparar en bostad, bokar en visning eller ändrar status.

Notisen säger vem som gjorde vad och öppnar bostaden. Den kommer ungefär en halv minut efter ändringen, så att en ändring som ångras direkt inte stör, och under dina tysta timmar väntar den. Den finns också kvar i listan under klockan. Tas en bokad visning bort får du veta det också. Under Inställningar > Notiser väljer du att få veta allt, bara visningar, svar och kontrakt, eller inget.

Spec: 7.4, 7.3. Page: /settings.

## 2026-12-22 — Improved — Restiden visar ditt eget färdsätt först

Räknar du med restid i poängen visas nu ditt eget färdsätt först på varje bostad, och du ser när en plats ligger över din maxtid.

Poängen säger vilka platser den bygger på och när någon restid fortfarande söks. Under Sökning > Platser kan du ändra namn och adress på en plats, ångra om du tar bort fel, och ställa in hur mycket restiden väger. Inställningarna sparas direkt.

Spec: 6, 7.8. Page: /search/places.

## 2026-12-22 — Added — Dra för att uppdatera

Dra nedåt högst upp bland bostäderna i den installerade appen, så hämtas det senaste direkt.

Kom det en ny bostad trycker du på Visa för att se den, även om dina filter döljer den. Det den andra i hushållet har ändrat syns också. Går det inte att uppdatera, till exempel utan täckning, får du veta det och listan ligger kvar. Hos hyresvärdarna och Qasa letar appen som vanligt en gång i timmen.

Page: /.

## 2026-12-22 — Added — Svep för att spara eller dölja

Svep en bostad åt höger för att spara den och åt vänster för att dölja den, direkt i listan på mobilen.

Medan du drar syns vad som händer när du släpper, och drar du tillbaka händer inget. Knapparna Spara och Dölj finns kvar, och Ångra gäller alla bostäder du döljer i följd. Under Dolda visar ett svep åt höger bostaden igen. Går något inte att spara kan du försöka igen direkt.

Spec: 7.2. Page: /.

## 2026-12-22 — Added — Fota en lapp om en ledig bostad

Ser du en lapp om en ledig lägenhet på en dörr eller anslagstavla kan du fota den, så fyller AI i annonsen.

Knappen Fota en lapp finns när du lägger till en annons. Texten på lappen visas bredvid formuläret, så att du kan rätta den innan du sparar, och bilden sparas inte. Tryck på Jag står här för att spara platsen, så syns bostaden på kartan och får restider.

Du hittar sidan med Lägg till högst upp i listan. Det du har skrivit finns kvar om täckningen försvinner, om du lämnar sidan eller läser en text igen, och formuläret fälls ihop när AI har hittat uppgifterna.

Spec: 5. Page: /listings/new.

## 2026-12-22 — Added — Antal olästa på appens ikon

Appens ikon på hemskärmen visar hur många olästa notiser du har, även när appen är stängd.

Siffran är densamma som vid dörrklockan och försvinner när du har läst notiserna. På iPhone behöver appen ligga på hemskärmen och notiser vara tillåtna. Den syns också när appen är installerad på en dator. Android visar ingen siffra, utan markerar själv ikonen när en notis väntar.

Spec: 7.4.

## 2026-12-22 — Added — Bilder från visningen

Ta bilder direkt i checklistan under visningen, så ser ni dem båda och hittar dem igen när ni sätter betyg.

Bilderna görs mindre i telefonen och sparas utan uppgift om var de togs. Utan täckning väntar de i telefonen tills det går att skicka dem. Fotar du från en punkt i listan, till exempel Fukt eller lukt, visas bilden där. Tryck på en bild för att se den stor eller ta bort den, och ångra om det blev fel.

Spec: 7.15.

## 2026-12-22 — Added — Berätta hur visningen var

Prata in eller skriv vad du tyckte efter en visning, så gör AI det till en kort anteckning och föreslår betyg.

Fältet finns där du sätter betyg på bostaden. Varje förslag visar dina egna ord, och inget sparas förrän du gör det. Tryck på mikrofonen på mobilens tangentbord, eller på Prata in där webbläsaren kan lyssna. Knappen finns också vid anteckningen i visningens checklista. Appen får bara texten, aldrig ljudet.

Spec: 7.3, 7.15, 10.

## 2026-12-22 — Added — Flyttplan när kontraktet är skrivet

När en bostad har fått status Kontrakt skrivet kan ni göra en flyttplan: en gemensam checklista med datum för uppsägning, el, flyttanmälan och resten.

Ni svarar på när ni flyttar in och om ni hyr i dag, och appen föreslår datumen. Planen säger hur länge ni betalar dubbel hyra, och ni ändrar som ni vill och väljer vem som gör vad. Flyttas inflyttningsdagen följer datumen med, utom de ni själva har ändrat. Appen påminner innan något ska vara klart, och planen ligger överst bland bostäderna tills flytten är över. Då frågar appen om sökandet är slut, och du kan stänga av dina larm.

Spec: 7.19, 7.3, 7.4, 7.7.

## 2026-12-22 — Improved — Sidorna öppnas direkt

Flikar, avsnitt och bostäder öppnas i samma stund som du trycker, och bakåt går lika fort.

Appen hämtar det du troligen öppnar härnäst i förväg och frågar alltid servern igen när sidan visas. Har något ändrats uppdateras sidan av sig själv. Inget av det sparas i telefonen när appen stängs, och med datasparläge på hämtas inget i förväg.

Spec: 9, 10.

## 2026-12-22 — Fixed — Om området hittar kartuppgifter igen

Är den ena kartservern nere hämtas det som finns nära bostaden från en annan.

Tidigare stod det att uppgifterna inte kunde hämtas så länge en enda server var nere. Detsamma gäller vårdcentral, matbutik och busstation som läggs till för era områden under Sökning > Platser.

Spec: 7.18, 7.8.

## 2026-12-22 — Added — Så är området runt bostaden

Se på bostadens sida vad som finns nära, vad som kan höras och när solen når balkongen.

Under Om området står avståndet fågelvägen till närmaste matbutik, busshållplats, apotek, park eller strand, förskola och skola, och om en större väg, järnväg eller bar ligger nära. Du ser också möjliga soltimmar i mars, juni och december. Står det i annonsen åt vilket håll balkongen vetter är det redan ifyllt, annars väljer du själv, och valet gäller för er båda. Uppgifterna kommer från OpenStreetMap, som kan sakna saker, och de påverkar inte poängen.

Spec: 7.18.

## 2026-12-22 — Improved — Meddelanden, svar och betyg sparas direkt

När du svarar att du skickat meddelandet till hyresvärden syns anteckningen och Ansökt direkt.

Detsamma gäller det du sparar från hyresvärdens svar och ditt eget betyg efter en visning. Går något inte att spara säger appen till, och det du skrev finns kvar så att du kan försöka igen. Den andras betyg hämtas som förut först när ditt är sparat.

Spec: 7.3, 7.6, 7.15.

## 2026-12-22 — Added — Restider med buss och tåg

Se hur lång tid det tar med buss och tåg från varje bostad till jobbet, skolan och era andra egna platser.

Bostadens sida och kartan visar tiden från dörr till dörr, antal byten och hur många resor som är framme under de två timmarna innan. Resorna söks för en vanlig tisdag, framme senast 08:30. Ändra tiden för varje plats under Sökning > Platser. Där kan du också välja Buss och tåg som färdsätt för restiden i din poäng. Nya bostäder får sina resor efter hand.

Spec: 7.8, 6. Page: /search/places.

## 2026-12-22 — Added — Checklista under visningen

Öppna checklistan i telefonen under visningen: markera vattentryck, täckning och fukt som Bra, Sådär eller Dåligt, och skriv svaren från hyresvärden.

Lägg till egna punkter och frågor. Ni ser samma lista på båda telefonerna, och det ni noterade finns där ni sätter betyg. Utan täckning ligger allt kvar i telefonen och skickas när du är uppkopplad igen. Från en timme före visningen visar startsidan en knapp till listan, och om du vill öppnas den av sig själv när du är framme. Din plats lämnar aldrig telefonen.

Spec: 7.15, 7.7.

## 2026-12-22 — Improved — Spara och ändra utan att vänta

När du sparar, döljer eller ändrar status på en bostad syns det direkt, i stället för efter en eller två sekunder.

Detsamma gäller anteckningar, platser och köer. Skulle något inte gå att spara, till exempel utan täckning, går ändringen tillbaka och appen säger till. Svarar du Avbryt på frågan om något ska tas bort, så tas det inte längre bort ändå.

Spec: 7.2, 7.3, 7.8, 7.14.

## 2026-12-21 — Improved — Bostäderna visas i svaret när du frågar

När du frågar om bostäderna visas de som svaret nämner som nyckelbrickor under texten, med poäng, hyra och status.

Tryck på en bricka för att öppna bostaden. Under svaret får du också ett par förslag på vad du kan fråga härnäst, och ett tryck ställer frågan. Samtalet finns kvar när du öppnar en bostad och går tillbaka, tills du stänger appen, och frågefältet följer med längst ner. I mobilen ligger Fråga nu ovanför listan. Halvskrivna länkar blinkar inte längre medan svaret skrivs, och med stor text får uppgifterna på brickorna plats.

Spec: 7.17. Page: /listings/ask.

## 2026-12-21 — Added — Skillnaderna i korthet när ni jämför

Tryck på Sammanfatta skillnaderna när du jämför bostäder, så skriver AI några meningar om det som spelar roll för er båda.

Varje mening har en länk till raden i tabellen den bygger på. Den väger in er högsta hyra, era reglage, restiderna och era betyg, och inget sparas. Tabellen visar nu också den andras poäng, skick, restider och vad ni är överens och oense om efter visningen.

Bostädernas namn följer med när du bläddrar, och det som är lika för alla är samlat under tabellen. En hyra över din gräns är markerad, och dina val är kvar när du går tillbaka till sparade.

Spec: 7.3.

## 2026-12-21 — Improved — Spara, dölj och ångra på bostadens sida

Spara, dölj eller skriv till hyresvärden direkt från nyckelbrickan överst på bostadens sida, och ångra om det blev fel.

Brickan visar också er status och vem som satte den, om det är första- eller andrahand och hur många dagar som är kvar att söka. I telefonen kommer bostaden och kostnaderna före ansökan. Tryck på poängen för att se bostadens egna värden bredvid det du söker.

Spec: 7.2, 7.3, 7.6.

## 2026-12-21 — Improved — Bilderna laddar snabbare

Bilderna på bostadens sida, i flödet och i jämförelsen hämtas i en mindre storlek, så att de syns fortare och drar mindre surf.

Bostadens sida går också att läsa med dubbelt så stor text på telefonen, och små länkar är lättare att träffa.

Spec: 7.2.

## 2026-12-21 — Improved — Skicket bedöms av AI

AI läser annonsens text och första bilder och bedömer bostadens skick, så att poängen inte bara går på ord som nyrenoverad.

Tryck på poängen på en bostads sida för att se varför: en mening, orden i annonsen och vilka bilder det bygger på. Tryck på en bilds nummer för att öppna den. Nya bostäder bedöms när de hämtas och de som redan finns efter hand. Tills dess, och när AI är avstängt, går poängen på orden i texten som förut.

Spec: 7.2.

## 2026-12-21 — Added — Låt chatten föreslå ändringar

Under Fråga om bostäderna kan svaret nu föreslå en status, en visningstid eller en anteckning, och du godkänner med ett tryck.

Skriv till exempel att ni har visning på torsdag klockan 17. Ett kort visar vilken bostad det gäller och exakt vad som ändras. Inget sparas förrän du godkänner det, och du kan ångra på samma kort. Chatten kan aldrig dölja eller ta bort bostäder.

Spec: 7.17. Page: /listings/ask.

## 2026-12-21 — Improved — Tydligare fält att skriva i

Fält som du skriver eller väljer i har fått en mörkare kant, så att de syns bättre i alla färgteman.

## 2026-12-21 — Fixed — Större text får plats

Har du ställt in större text i webbläsaren får sidhuvudet och menyn med avsnitt nu plats på telefonen.

Tidigare hamnade Logga ut utanför skärmen. Avsnitten står nu under varandra när texten är stor.

## 2026-12-21 — Added — AI läser annonsen du klistrar in

Klistra in eller dela en annons, så läser AI texten och fyller i hyra, rum, adress, datum och annat som står där.

Överst ser du vad som hittades och vad som saknas, och du kan spara direkt därifrån. Det som inte framgår tydligt lämnas tomt. På iPhone kan du nu skicka ett inlägg till Flyttapp med en genväg; hur du gör står under Snabbare från Facebook när du lägger till en annons. Delar du något när du är utloggad finns det kvar när du har loggat in.

Spec: 5. Page: /listings/new.

## 2026-12-21 — Added — Läs hyresvärdens svar

Klistra in ett mejl eller sms från hyresvärden på bostadens sida, så föreslår AI status, visningstid och sista ansökningsdag.

Varje förslag visar vad hyresvärden skrev, och inget sparas förrän du godkänner det. Ber de om dokument ser du vilka som redan är klara under Redo att söka. Texten ligger kvar på din enhet tills du är klar, men sparas inte i appen. Den skickas till AI-tjänsten med de namn och kontaktuppgifter som står i den.

Spec: 7.3, 7.7.

## 2026-12-21 — Improved — Se vad som saknas i poängen

På en bostads sida står det nu vid poängen hur många uppgifter som saknas, som i flödet.

Tryck på poängen så står det först vilka de är. Den röda knappen Saknar uppgifter, som inte gick att läsa, är borta. Bara det du själv har gett vikt räknas som saknat, även i flödet.

Spec: 7.2.

## 2026-12-21 — Fixed — AI-utkastets ruta ligger inte längre i vägen

Rutan om att texten är ett utkast från AI ligger nu ovanför meddelandet i stället för att täcka sidan.

Du kan stänga den med krysset när du vill behålla utkastet. Ångra utkastet finns kvar i rutan tills du stänger den. Detsamma gäller rutan som visas när du byter mall eller språk.

Spec: 7.6.

## 2026-12-21 — Improved — Spara medan du tittar på bilderna

Under bilderna i full storlek står din poäng, hyran och adressen, och du kan spara bostaden utan att stänga bilderna.

När bostaden redan är sparad eller har kommit längre visar en stämpel var den står. Går det inte att spara säger appen det, och du kan försöka igen.

## 2026-12-21 — Added — Bilderna i full storlek

Tryck på en bild på en bostads sida för att se den över hela skärmen.

Lappen på första bilden säger hur många bilder bostaden har, och en bostad utan bilder säger det. Svep eller använd pilarna för att bläddra. Stäng med krysset, genom att dra bilden nedåt, med telefonens tillbaka eller genom att trycka bredvid bilden; du kommer tillbaka till bilden du tittade på. Appen hämtar en större version av bilden där källan har en, i den storlek skärmen behöver, och visar den mindre bilden medan den större laddar.

## 2026-12-21 — Fixed — Annonsen sparas bara en gång

Medan en ny annons sparas står det Sparar… på knappen, och ett andra tryck sparar den inte en gång till.

Likadant visar Fyll i från texten att texten läses.

## 2026-12-21 — Improved — Tydligare fel när en annons inte sparas

När en annons inte går att spara står det nu under varje fält vad som är fel, till exempel att hyran ska vara ett heltal.

Överst listas fälten som behöver rättas, med länkar till dem, och markören hamnar i det första. Belopp som skrivs med enheten, som ”8 500 kr” eller ”8500:-”, godtas nu.

## 2026-12-21 — Fixed — Inklistrade annonser går att spara direkt

En inklistrad eller delad annons får nu en rubrik från inläggets första rad, så att den går att spara utan att du skriver något.

Står det en gata i inlägget fylls adressen i, och nämns ett av era sökområden fylls området i. Förut fick nästan varje inklistrat inlägg felet att adress eller rubrik saknades. Det du redan har skrivit i fälten skrivs inte längre över när du trycker Fyll i från texten.

Spec: 5.

## 2026-12-21 — Added — Dela en annons till Flyttapp

Ett inlägg från en Facebook-grupp blir en annons utan att du behöver kopiera och klistra in.

På Android trycker du Dela på inlägget och väljer Flyttapp, så öppnas Lägg till med texten och länken ifyllda; appen måste vara installerad, och det fungerar inte på iPhone. På datorn drar du knappen under Snabbare från Facebook på Lägg till till bokmärkesfältet, markerar texten i ett inlägg och klickar på bokmärket. Du kontrollerar alltid fälten innan något sparas.

Har ni redan en annons med samma länk säger appen det och länkar till den, så att samma inlägg inte blir två annonser. Vill du ändå spara trycker du Spara ändå.

Spec: 5. Page: /listings/new.

## 2026-12-21 — Improved — Se vad som är nytt i flödet

Det är lättare att se vad som har kommit: tryck på Nya överst i Bostäder för att bara se de nya bostäderna.

En bostad räknas som ny om den kom efter ditt förra besök, och alltid ett dygn, så märkningen Ny försvinner inte bara för att du tittade in snabbt. Välj Nyast först för att sortera efter när bostäderna dök upp. På telefonen tar knapparna ovanför listan mindre plats: vikter och filter öppnas från knappen bredvid sökfältet, i ett blad över listan, så att du ser hur den sorteras om. Där kan du också dölja alla bostäder under en viss poäng på en gång.

Allt går att ångra längst ner på skärmen, även Spara och Rensa allt, och Dölj står längre ifrån Spara.

Spec: 7.2. PR: #166. Page: /.

## 2026-12-21 — Improved — Meddelandet till hyresvärden

Meddelandet på en bostad minns din mall och ditt språk och visar hela brevet först.

Mall, språk och länk ligger på en rad ovanför texten, och nästa bostad börjar med den mall och det språk du senast kopierade med. Kopiera och öppna hos annonsen öppnar bara annonsen när texten verkligen är kopierad. Byter du länk byts den i din egen text, och appen säger till när länken snart slutar gälla. Efter Spara som skickat stämplas meddelandet som skickat, med status Ansökt, och Nej, inte än stänger frågan.

Spec: 7.6.

## 2026-12-21 — Added — Skriv ansökan med AI

Låt AI skriva om meddelandet till hyresvärden till en personlig ansökan för just den bostaden.

Tryck på Skriv med AI under meddelandet på en bostad och välj vilka uppgifter AI får använda, från början samma som i er sparade sammanfattning. Utkastet hamnar i rutan på meddelandets språk, och du läser och ändrar det innan du skickar, eller ångrar det. Bara meddelandet, annonsen och uppgifterna du valt skickas till AI-tjänsten, och inget sparas. Byter du mall, språk eller länk kan du ångra det, och texten finns kvar om du går till annonsen för att klistra in den. Huvudknappen kopierar meddelandet och öppnar annonsen i ett steg, och Skriv till hyresvärden överst på bostaden tar dig dit.

Spec: 7.6.

## 2026-12-21 — Added — Visa introduktionen igen

Gå igenom de första stegen en gång till utan att ta bort kontot.

Tryck på Visa introduktionen under Inställningar > Konto, eller gå direkt till ett steg därifrån. Det du har sparat står ifyllt, steg du redan svarat på kan du hoppa över, och Avsluta introduktionen tar dig tillbaka när du vill.

Inget raderas. Byter du hushållets namn eller ort gäller det er båda och den andra får en notis, och en ny ort hämtar från sina egna hyresvärdar. Dina andra enheter påverkas inte.

Spec: 7.1. Page: /settings/account.

## 2026-12-21 — Fixed — Tydligare tips i tomma fält

Den ljusa hjälptexten i tomma fält, som exemplet i sökfältet, är lättare att läsa, särskilt i mörkt läge.

PR: #164.

## 2026-12-21 — Added — Sök med egna ord i flödet

Skriv vad ni letar efter överst i Bostäder, till exempel ”trea under 9 000 kr med balkong”, så visar flödet bara de bostäder som passar.

Sökningen blir filter under fältet, som du tar bort med ett tryck eller ändrar direkt, som hyran. Bostäder som inte uppger till exempel balkong räknas för sig, så du kan visa dem också. Hittas inget föreslår flödet vilket filter du kan släppa. Det som inte går att filtrera på, som ”nära skolan”, står under fältet. Texten läses av AI, eller med enkla regler när AI är avstängt.

Spec: 7.2. PR: #164. Page: /.

## 2026-12-21 — Improved — Vad som ändrades på vakanssidan

När en hyresvärd ni följer ändrar sin vakanssida utan att någon ny bostad kunde läsas ut, säger notisen nu i en mening vad som ändrades.

Till exempel att en tvåa på Storgatan har lagts till. Meningen skrivs av AI och är märkt så. Ett tryck på notisen öppnar en sida med meningen och en knapp till hyresvärdens egen vakanssida. Går det inte att säga vad som ändrades står det som förut att du får titta själv.

Spec: 7.4, 7.10. PR: #165.

## 2026-12-21 — Added — Önskemål med egna ord

Beskriv vad du letar efter med egna ord, så fyller appen i dina önskemål och vikter.

Skriv till exempel ”en lugn tvåa med trädgård nära centrum, högst 9 000 i månaden, från mars” under Sökning > Önskemål eller i steget om önskemål när du kommer igång. Du ser vad som fylls i och vad i texten som inte gick att använda innan något sparas. Texten läses av AI och sparas inte.

Spec: 7.1. PR: #167. Page: /search.

## 2026-12-21 — Improved — Flödet på smala telefoner

Flödet går inte längre att dra i sidled på en smal telefon, och flikraden visar när fler flikar finns utanför kanten.

Brickans knappar bryts till en ny rad när de inte får plats, och Saknar uppgifter är lättare att träffa. När du öppnar poängen står det också vad Bra matchning och månadskostnaden betyder.

PR: #153.

## 2026-12-21 — Added — Fråga om bostäderna

Fråga med egna ord om bostäderna ni har samlat, till exempel vilka treor med balkong som har visning den här veckan.

Tryck på Fråga om bostäderna överst i Bostäder. Svaret bygger bara på hushållets egna annonser, statusar och anteckningar, och varje bostad det nämner är en länk till dess sida. Chatten läser bara, så status och anteckningar ändrar du som förut på bostadens sida. Inget av samtalet sparas. Svaren skrivs av AI och svarar på ditt språk.

Spec: 7.17. PR: #152. Page: /listings/ask.

## 2026-12-21 — Added — Daglig sammanfattning av nya bostäder

Få en notis om dagen med alla nya bostäder i stället för, eller utöver, en notis per bostad.

Slå på den under Inställningar > Notiser och välj när den ska komma, som standard klockan 08. Den säger hur många nya bostäder som kommit i era områden sedan förra gången och visar de tre bästa enligt dina vikter. Ett tryck öppnar flödet med de nya bostäderna överst. En dag utan nya bostäder kommer ingen sammanfattning.

Spec: 7.4. PR: #143. Page: /settings.

## 2026-12-20 — Added — Kort sammanfattning av varje bostad

Läs vad en bostad är i en mening, och vad ni bör fråga hyresvärden om innan ni söker.

Sammanfattningen står på bostadens sida under Kort sagt (AI), och meningen syns också på brickan i flödet. Varje sak att fråga om visar annonsens egna ord den bygger på. Den skrivs av AI från annonsens text och görs om bara när texten ändras.

Spec: 7.2. PR: #130.

## 2026-12-20 — Added — Nyheter i appen

Se vad appen har fått, förbättrat och rättat under Inställningar > Nyheter.

Varje ny funktion får en kort post där, nyast först. När något nytt har kommit märks fliken Inställningar med en prick tills du öppnar sidan. Det du inte hade sett är märkt Oläst under besöket.

Spec: 7.16. PR: #129.

## 2026-12-20 — Improved — Alla byar i ortlistan

Välj vilken ort i Sverige som helst som sökområde, även byar och småorter.

Listan har nu alla befolkade orter i Sverige, inte bara orter med minst 1 000 invånare. Orter du redan har valt ligger kvar som förut.

Spec: 7.10. PR: #126. Page: /search/areas.

## 2026-12-20 — Added — Kom igång steg för steg

Ett nytt konto tar dig i några korta steg från hushåll och ort till ett flöde med bostäder från din egen ort.

Först hushållet och orten, som krävs. Sedan dina önskemål, en inbjudan till den andra medlemmen och den här enheten, som du kan hoppa över. Den som blir inbjuden svarar bara på namn, önskemål och enhet.

Spec: 7.1. PR: #112.

## 2026-12-20 — Improved — Nästa steg på nyckelbrickan

Flytta en sparad bostad till nästa steg med ett tryck, direkt på nyckelbrickan i flödet.

Brickan stämplar var ni står, till exempel Ansökt. Knappen föreslår steget som brukar komma härnäst, som Vi har sökt eller Vi har visning. Ändra visar alla steg, avsluten och visningstiden, och där kan du också ta bort bostaden ur sparade.

Spec: 7.3. PR: #111.

## 2026-12-20 — Added — Besked när en hyresvärds lediga-sida ändras

Få veta när en hyresvärd ni följer har ändrat sin sida med lediga bostäder utan att appen hittade en ny bostad där.

Beskedet länkar till sidan så att ni kan titta själva. Det kommer högst en gång om dagen för varje hyresvärd.

Spec: 5, 7.4. PR: #103.

## 2026-12-20 — Added — Stångåstaden i Linköping

Lediga bostäder hos Stångåstaden i Linköping hämtas nu varje timme.

De syns i flödet för hushåll som har Linköping som sökområde och följer Stångåstaden.

Spec: 5. PR: #108. Page: /search/areas.

## 2026-12-20 — Added — Redo att söka och ansökan som PDF

Bocka av vilka papper varje medlem har klara, och gör en ansökan som PDF från varje bostad med ett tryck.

Under Ekonomi > Underlag finns en lista över det hyresvärdar brukar be om, som anställningsbevis och referenser. Appen sparar bara att ett papper är klart och när, aldrig själva papperet. Knappen Ansökan som PDF på en bostad använder hushållets sparade val och lägger till bostadens hyra och adress.

Spec: 7.5. PR: #104. Page: /finances/summary.

## 2026-12-20 — Added — Betygsätt en bostad efter visningen

Efter en visning betygsätter ni bostaden var för sig, och ser varandras betyg först när båda har svarat.

Du ger ett helhetsbetyg och kan betygsätta ljus, planlösning, skick och mer. När båda har betygsatt visar bostadens sida var ni håller med varandra och var ni tycker olika. Betyget ändrar aldrig poängen.

Spec: 7.15. PR: #106.

## 2026-12-20 — Added — Besked när någon lämnar hushållet

Den som stannar i hushållet får ett besked när den andra medlemmen lämnar.

Den som har tagits bort, har lämnat eller vars hushåll har raderats får veta varför när de skapar ett nytt hushåll.

Spec: 7.1. PR: #102.

## 2026-12-20 — Added — Bostadsköer med påminnelser

Skriv upp vilka bostadsköer du står i under Sökning > Köer, och få en påminnelse innan en kö måste förnyas.

Sidan visar hur länge du har stått i varje kö och när den ska förnyas härnäst. Påminnelsen kommer 30 och 7 dagar innan, på dagen och en vecka efter. Appen räknar aldrig köpoäng, den länkar till hyresvärdens egen sida.

Spec: 7.14. PR: #101. Page: /search/queues.

## 2026-12-20 — Added — Restid i poängen

Låt restiden till dina egna platser väga in i poängen, med ett eget reglage.

Under Sökning > Platser väljer du vilka platser som räknas, hur du tar dig dit och hur lång tid som är bra. En bostad längre bort än din längsta tid får låg poäng för restid.

Spec: 6, 7.8. PR: #100. Page: /search/places.

## 2026-12-19 — Added — Platser och restider

Se hur lång tid det tar att gå, cykla och köra från varje bostad till platser som spelar roll för er.

Lägg till egna platser, som jobb och skola, under Sökning > Platser. Varje sökområde får också vanliga platser som affär, vårdcentral och busstation, som ni kan dölja. Restiderna syns på bostadens sida och på kartan.

Spec: 7.8. PR: #95. Page: /search/places.

## 2026-12-19 — Fixed — Bara ert hushålls källfel i flödet

Flödet varnar bara när en källa för era egna sökområden inte gick att hämta.

Förut kunde ett fel för ett annat hushålls område synas hos er.

PR: #94.

## 2026-12-19 — Improved — Ett nytt sökområde larmar inte för gamla bostäder

Lägg till ett sökområde utan att få en notis för varje bostad som redan låg ute där.

Appen hämtar bara det som saknas för det nya området. Bostäderna det tar in syns i flödet direkt, men larmar ingen.

Spec: 7.10. PR: #93.

## 2026-12-19 — Added — Bostadens läge på kartan

En bostads sida visar var den ligger på en liten karta, med en länk till kartappen.

Spec: 7.8. PR: #92.

## 2026-12-19 — Improved — Områdets egna hyresvärdar först

Under Sökning > Områden visas bara hyresvärdarna i områdets kommun, och du kan söka efter andra.

Spec: 7.10. PR: #91. Page: /search/areas.

## 2026-12-19 — Improved — Bättre på telefonen

Appen svarar bättre på tryck i telefonen, och sidbytena glider mjukare.

Den som har valt mindre rörelse på sin enhet får enkla övergångar.

PR: #90.

## 2026-12-19 — Added — Bostäderna på en karta

Visa flödet som en karta, med varje bostad som en nål i färgen för sin poäng.

Välj Lista eller Karta överst i flödet. Tryck på en nål för att se bostaden i ett blad nederst.

Spec: 7.8. PR: #89. Page: /.

## 2026-12-19 — Added — Ladda ner din data

Ladda ner allt appen har sparat om dig som en fil under Inställningar > Konto.

Spec: 7.1, 10. PR: #87. Page: /settings/account.

## 2026-12-19 — Added — En sida när du är offline

Den installerade appen säger tydligt när du inte är uppkopplad, i stället för att visa ett fel.

PR: #86.

## 2026-12-19 — Added — Notiser i appen

Alla larm och påminnelser sparas också i en lista i appen, som du når från klockan överst.

Klockan visar hur många du inte har läst. Du får dem i listan även på en enhet utan pushnotiser. Notiserna sparas i 90 dagar.

Spec: 7.4, 7.7. PR: #79, #84. Page: /notifications.

## 2026-12-19 — Improved — Appen ordnad efter uppgift

Flikarna heter nu Bostäder, Sökning, Ekonomi och Inställningar, efter det du gör där.

Önskemål, områden och hyresvärdar ligger under Sökning. Kostnader ligger under Ekonomi, och hushållet under Inställningar. Gamla länkar leder fortfarande rätt.

PR: #81.

## 2026-12-19 — Added — Byt e-postadress

Byt adressen du loggar in med under Inställningar > Konto.

Bytet gäller när du har bekräftat det från både den gamla och den nya adressen.

Spec: 7.1. PR: #77. Page: /settings/account.

## 2026-12-19 — Added — Radera ditt konto

Radera ditt eget konto under Inställningar > Konto.

Spec: 7.1, 10. PR: #76. Page: /settings/account.

## 2026-12-19 — Added — Felsidor som hjälper

En adress som inte finns, eller en bostad som är borta, ger en sida som säger vad som hände och var du kan gå vidare.

PR: #75.

## 2026-12-19 — Added — Lämna hushållet eller ta bort en medlem

Lämna hushållet, eller ta bort den andra medlemmen, under Inställningar > Hushåll.

Den sista medlemmen lämnar genom att radera hushållet.

Spec: 7.1. PR: #74. Page: /settings/household.

## 2026-12-19 — Added — HKM i Simrishamn

Lediga bostäder hos HKM i Simrishamn hämtas nu varje timme.

Spec: 5. PR: #73. Page: /search/areas.

## 2026-12-19 — Added — Jämför sparade bostäder

Jämför två eller tre sparade bostäder sida vid sida.

Välj dem i vyn Sparade, så ställs de bredvid varandra rad för rad.

Spec: 7.3. PR: #71.

## 2026-12-19 — Improved — Flikarna stannar kvar

Flikarna överst ligger kvar när du scrollar, så att du alltid når dem.

PR: #70.

## 2026-12-19 — Improved — En tydligare ekonomisida

Ekonomisidan har ett blad per medlem och en kolumn med det hyresvärden ser.

PR: #68. Page: /finances.

## 2026-12-19 — Improved — Ett ändrat sökområde hämtas direkt

När du lägger till eller ändrar ett sökområde hämtas dess bostäder direkt, inte först vid nästa timme.

Bostäder utanför hushållets områden försvinner ur flödet.

Spec: 7.10. PR: #69. Page: /search/areas.

## 2026-12-19 — Improved — Bostadens sida i tydliga delar

En bostads sida är nu ordnad i nyckelbrickan, ansökan, bostaden och kostnaderna.

PR: #67.

## 2026-12-19 — Added — Vad flytten kostar

Varje bostad visar vad det kostar att flytta in: första hyran, depositionen och flytthjälpen.

Depositionen läses ur annonsen när den står där. Annars används hushållets vanliga antal hyror, som du ställer in under Ekonomi > Kostnader.

Spec: 7.5. PR: #66.

## 2026-12-19 — Improved — Ett nytt utseende

Appen ser ut som ett hem, med nyckelbrickor för bostäderna och fyra färgscheman att välja mellan.

Lampljus är förvalt, och Grön dörr, Skymning och Marin finns under Inställningar > Enhet. Sidbyten och brickor rör sig lugnt.

PR: #64, #65. Page: /settings/device.

## 2026-12-19 — Added — Månadskostnad och hyra mot inkomst

Varje bostad visar en uppskattad kostnad i månaden och om er inkomst räcker enligt hyresvärdens regel.

Kostnaden är hyran plus el, värme, vatten, internet och era andra kostnader. Regeln är som standard att inkomsten ska vara tre gånger hyran. Båda ställer du in under Ekonomi > Kostnader.

Spec: 7.2, 7.5. PR: #62.

## 2026-12-19 — Added — Påminnelser innan det är för sent

Få en påminnelse före sista ansökningsdag och före en visning.

Du får också en påminnelse när en bostad har legat i Sparade ett tag, och när en sparad bostad tas bort ur annonserna.

Spec: 7.7. PR: #61. Page: /settings.

## 2026-12-19 — Added — Hyresvärdar från Boio

Omkring 200 hyresvärdar från Boio finns nu att välja bland, och deras bostäder hämtas via Boio.

Spec: 5, 7.10. PR: #60. Page: /search/areas.

## 2026-12-19 — Added — Skapa ett eget konto

Vem som helst kan nu skapa ett konto med sin e-post, och läsa hur appen hanterar personuppgifter.

Spec: 7.1, 10. PR: #48.

## 2026-12-19 — Added — Hyresvärdar med en enkel lediga-sida

Hyresvärdar som listar lediga bostäder som vanlig text på sin webbplats kan nu läsas varje timme.

Bostäderna får hyresvärdens namn som källa i flödet.

Spec: 5, 7.10. PR: #47.

## 2026-12-19 — Improved — Sparade och dolda bostäder

Hitta sparade och dolda bostäder i flödets vyer Alla, Sparade och Dolda, och sätt status snabbare.

Spec: 7.3. PR: #41. Page: /.

## 2026-12-19 — Added — Välj orter ur en lista

Välj sökområdets ort ur en lista över svenska orter, i stället för att skriva in den själv.

Spec: 7.10. PR: #40. Page: /search/areas.

## 2026-12-19 — Added — MKB i Malmö

Lediga bostäder hos MKB i Malmö hämtas nu varje timme.

Spec: 5. PR: #39. Page: /search/areas.

## 2026-12-19 — Added — Lokala hyresvärdar

Välj vilka lokala hyresvärdar varje sökområde ska följa, och föreslå en som saknas.

Spec: 7.10. PR: #36. Page: /search/areas.

## 2026-12-19 — Improved — Ändringar sparas direkt

Fält sparas så fort du ändrar dem, utan någon spara-knapp.

PR: #34.

## 2026-12-19 — Added — Meddelanden till hyresvärdar

Skriv mallar för meddelanden till hyresvärdar, och fyll i dem från varje bostad.

Mallarna ligger under Ekonomi > Mallar. På en bostad fylls hyresvärdens namn, adressen och era uppgifter i åt dig.

Spec: 7.6. PR: #33. Page: /finances/summary.

## 2026-12-19 — Added — Installera appen steg för steg

Appen visar hur du installerar den och slår på notiser, med steg som passar just din telefon och webbläsare.

Spec: 7.4. PR: #32. Page: /settings/device.

## 2026-12-19 — Improved — Snabbare sidbyten

Sidorna byts snabbare, och ett tryck på en flik syns direkt.

PR: #31.

## 2026-12-19 — Added — Ekonomi och sammanfattning för hyresvärden

Spara hushållets inkomster och gör en sammanfattning för hyresvärden, som PDF eller som en länk.

Du väljer vilka uppgifter som syns. En länk slutar gälla efter en tid, och du kan dra tillbaka den när som helst. Appen sparar aldrig personnummer, bankuppgifter eller lönebesked.

Spec: 7.5. PR: #26. Page: /finances/summary.

## 2026-12-19 — Added — Boio och samma bostad från flera källor

Bostäder från Boio hämtas nu också, och samma bostad från flera källor visas som en.

Spec: 5. PR: #24.

## 2026-12-19 — Added — Sökområden

Hushållet väljer själv vilka orter det söker i, och får bara bostäder därifrån.

Spec: 7.10. PR: #13. Page: /search/areas.

## 2026-12-19 — Added — Pushnotiser för bra bostäder

Få en pushnotis när en ny bostad når över din gräns för poäng.

Du väljer gränsen och tysta timmar under Inställningar > Notiser. Under tysta timmar väntar notisen till morgonen.

Spec: 7.4. PR: #10. Page: /settings.

## 2026-12-19 — Added — Status, anteckningar och inte intresserad

Följ varje bostad från sparad till påskrivet kontrakt, skriv gemensamma anteckningar och göm de ni inte vill ha.

Spec: 7.3. PR: #6.

## 2026-12-19 — Added — Logga in med lösenord

Logga in med ditt eget lösenord, eller med en länk i e-posten.

Spec: 7.1. PR: #7.

## 2026-12-19 — Added — Bostäder med poäng

Bostäder från Qasa och Simrishamns Bostäder hämtas varje timme och får en poäng efter dina egna reglage.

Du kan också lägga in en bostad själv, eller klistra in en annons från Facebook. Var och en i hushållet har sina egna reglage.

Spec: 6, 7.2. PR: #5.

## 2026-12-19 — Added — Hushåll för två

Två personer delar ett hushåll, med var sin inloggning och gemensamma bostäder.

Spec: 7.1. PR: #4. Page: /settings/household.
