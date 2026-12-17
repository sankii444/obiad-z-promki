"""Szkicuje przepisy przez lokalny OmniRoute (model `auto`) na podstawie listy dań.

Użycie:  .venv\\Scripts\\python tools\\draft_recipes.py [plik_z_daniami.txt]
Wynik:   tools/drafts/batch_XX.json  (potem: python tools/check_recipes.py --merge)
Partie po 7 dań; gotowa partia (plik już jest) jest pomijana, więc nowe dania dopisuj na końcu listy,
najlepiej po linii „---”, od której zaczyna się nowa seria partii.

Szkice zawsze trzeba sprawdzić (tools/check_recipes.py) — model potrafi się pomylić.
"""
import concurrent.futures as cf
import json
import pathlib
import re
import sys
import time

import requests

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "tools" / "drafts"
LLM_URL = "http://127.0.0.1:20128/v1/chat/completions"

DISHES = """
Spaghetti bolognese | obiad
Makaron carbonara z boczkiem | obiad
Makaron z kurczakiem i szpinakiem w sosie śmietanowym | obiad
Makaron z tuńczykiem w sosie pomidorowym | obiad, kolacja
Makaron z cukinią, czosnkiem i fetą | obiad, kolacja | wege
Penne z pesto i kurczakiem | obiad
Zapiekanka makaronowa z brokułem i serem | obiad | wege
Łazanki z kapustą i kiełbasą | obiad
Makaron z pieczarkami w sosie śmietanowym | obiad | wege
Tortellini w sosie pomidorowym z mozzarellą | obiad, kolacja | wege
Kurczak curry z mleczkiem kokosowym i ryżem | obiad
Ryż smażony z jajkiem i warzywami | obiad, kolacja | wege
Kurczak w sosie słodko-kwaśnym z ryżem | obiad
Kurczak teriyaki z ryżem i brokułem | obiad
Risotto z pieczarkami | obiad | wege
Kasza gryczana z pieczarkami, cebulą i jajkiem sadzonym | obiad | wege
Pulpety w sosie pomidorowym z kaszą | obiad
Dal z czerwonej soczewicy z ryżem | obiad | wege
Curry z ciecierzycy i szpinaku z ryżem | obiad | wege
Chili con carne z ryżem | obiad
Kotlety mielone z ziemniakami i mizerią | obiad
Pieczone udka z kurczaka z ziemniakami z jednej blachy | obiad
Placki ziemniaczane ze śmietaną | obiad, kolacja | wege
Leczo z kiełbasą i cukinią | obiad, kolacja
Gulasz z kiełbasy z papryką i ziemniakami | obiad
Szybka fasolka po bretońsku | obiad
Kapusta zasmażana z kiełbasą i ziemniakami | obiad
Ryba w panierce z ziemniakami i surówką z marchewki | obiad
Łosoś z piekarnika z ryżem i brokułem | obiad
Kurczak z warzywami z jednej blachy | obiad
Shakshuka z pieczywem | kolacja, obiad | wege
Omlet z warzywami i serem | kolacja | wege
Wrapy z kurczakiem i warzywami | kolacja, obiad
Quesadilla z fasolą, kukurydzą i serem | kolacja | wege
Pizza na tortilli z szynką i pieczarkami | kolacja
Zapiekanki z bagietki z pieczarkami i serem | kolacja | wege
Tosty z szynką i serem z sałatką z pomidorów | kolacja
Jajecznica z kiełbasą i pomidorami z pieczywem | kolacja
Sałatka z kurczakiem w stylu cezar | kolacja, obiad
Sałatka grecka z fetą i pieczywem | kolacja | wege
Zupa pomidorowa z makaronem | obiad
Zupa krem z brokułu z grzankami | obiad, kolacja | wege
Zupa ogórkowa z ziemniakami | obiad
Krem z czerwonej soczewicy i marchewki | obiad, kolacja | wege
Pierogi ze sklepu podsmażane z cebulką i boczkiem | obiad, kolacja
Leniwe pierogi z masłem i bułką tartą | obiad, kolacja | wege
Naleśniki z twarogiem | kolacja, obiad | wege
Placki z cukinii z sosem czosnkowym | kolacja, obiad | wege
Kopytka lub gnocchi z masłem, szpinakiem i serem | obiad, kolacja | wege
Domowe burgery z mięsa mielonego | obiad, kolacja
Gyros z kurczaka w tortilli z sosem czosnkowym | obiad, kolacja
Makaron z krewetkami, czosnkiem i natką | obiad, kolacja
Kotlety z ciecierzycy z sosem jogurtowym | obiad | wege
Frittata ziemniaczana z cebulą | kolacja, obiad | wege
Ryż z kurczakiem i mrożonymi warzywami z jednej patelni | obiad
Zapiekanka ziemniaczana z boczkiem i serem | obiad
Hot dogi z parówkami, ogórkiem kiszonym i cebulką | kolacja | szybkie
Makaron z parówkami w sosie pomidorowym | obiad, kolacja | szybkie
Parówki w cieście francuskim z ketchupem | kolacja
Pasta jajeczna z majonezem na pieczywie z pomidorem | kolacja | wege | szybkie
Pasta z wędzonej makreli z jajkiem na kanapki | kolacja | szybkie
Makaron z wędzoną makrelą, pomidorami i czosnkiem | obiad, kolacja | szybkie
Szybki makaron z serem z jednego garnka | obiad, kolacja | wege | szybkie
Makaron z brokułem, czosnkiem i serem | obiad, kolacja | wege | szybkie
Grzanki z jajkiem sadzonym, serem i pomidorem | kolacja | wege | szybkie
Tortilla z jajecznicą, papryką i serem | kolacja | wege | szybkie
Sałatka z tuńczykiem, ryżem i kukurydzą | kolacja, obiad | szybkie
Sałatka makaronowa z szynką, groszkiem i kukurydzą | kolacja
Zupa krem z kalafiora z grzankami | obiad, kolacja | wege
Kalafior zapiekany z serem i bułką tartą | obiad, kolacja | wege
Curry z kalafiora i ciecierzycy z ryżem | obiad | wege
Kapuśniak z kiszonej kapusty z kiełbasą | obiad
Bigos z kiełbasą i pieczarkami na szybko | obiad
Kotlety schabowe z ziemniakami i surówką z kiszonej kapusty | obiad
Zupa krem z pora i ziemniaków | obiad, kolacja | wege
Makaron z porem i boczkiem w sosie śmietanowym | obiad
Tarta z porem i boczkiem na cieście francuskim | obiad, kolacja
Sałatka jarzynowa z pieczywem | kolacja | wege
Zupa krem z zielonego groszku z grzankami | obiad | wege
Zapiekanka z ciasta francuskiego ze szpinakiem i fetą | kolacja, obiad | wege
Gulasz wieprzowy z papryką i kaszą gryczaną | obiad
Karkówka z patelni z cebulą i ziemniakami | obiad
Schab w sosie pieczarkowym z ryżem | obiad
Wieprzowina z warzywami i ryżem z woka | obiad
Ryba pieczona z ziemniakami i warzywami z jednej blachy | obiad
Ryba w sosie pomidorowym z ryżem | obiad
Tortille z rybą w panierce i surówką z kapusty | kolacja, obiad
Makaron z łososiem i szpinakiem w sosie śmietanowym | obiad
Kurczak w panierce z frytkami z piekarnika i surówką | obiad
Miska burrito z kurczakiem, ryżem i fasolą | obiad
Udka w sosie sojowo-miodowym z ryżem i brokułem | obiad
Szpinak z jajkiem sadzonym i ziemniakami | obiad | wege
Kopytka z sosem pieczarkowym | obiad | wege
Kotlety jajeczne z ziemniakami i mizerią | obiad | wege
Zupa gulaszowa z mięsem mielonym | obiad
Pieczarki faszerowane serem z pieczywem | kolacja | wege
---
Barszcz czerwony z buraków z ziemniakami | obiad | wege
Krupnik z kaszą jęczmienną na udkach z kurczaka | obiad
Szybki rosół z makaronem na udkach z kurczaka | obiad
Zupa serowo-porowa z mięsem mielonym i serkiem topionym | obiad
Zupa z ciecierzycy z pomidorami i szpinakiem | obiad | wege
Kartoflanka — zupa ziemniaczana z boczkiem i majerankiem | obiad
Zupa fasolowa z kiełbasą | obiad
Krem z pieczonej papryki i pomidorów z grzankami | obiad | wege
Zupa pieczarkowa z makaronem | obiad | wege
Minestrone z makaronem i fasolą | obiad | wege
Zupa kalafiorowa z ziemniakami i koperkiem | obiad | wege
Zupa kokosowa z kurczakiem i pieczarkami w stylu tajskim, z ryżem | obiad
Zupa szpinakowa z jajkiem na twardo | obiad | wege
Domowy ramen z kurczakiem, jajkiem i sosem sojowym | obiad
Zupa rybna z warzywami i ziemniakami | obiad
Spaghetti aglio e olio z czosnkiem i chili | obiad, kolacja | wege | szybkie
Makaron z pesto, pomidorami i mozzarellą | obiad, kolacja | wege | szybkie
Leniwa lasagne z mięsem mielonym z jednego garnka | obiad
Spaghetti z klopsikami w sosie pomidorowym | obiad
Makaron z kiełbasą, papryką i cebulą | obiad
Makaron po azjatycku z warzywami, jajkiem i sosem sojowym | obiad, kolacja | wege
Makaron z sosem z soczewicy i pomidorów (wege bolognese) | obiad | wege
Tortellini z pieczarkami w sosie śmietanowym | obiad, kolacja | szybkie
Makaron z twarogiem i skwarkami z boczku | obiad
Zapiekany makaron z jabłkami i cynamonem | obiad, kolacja | wege
Makaron z makrelą w pomidorach z puszki | obiad, kolacja | szybkie
Penne arrabbiata z mozzarellą | obiad, kolacja | wege | szybkie
Makaron z szynką i groszkiem w sosie śmietanowym | obiad, kolacja | szybkie
Gnocchi z pesto i pomidorkami | obiad, kolacja | wege | szybkie
Gnocchi zapiekane w sosie pomidorowym z mozzarellą | obiad | wege
Kuskus z warzywami i ciecierzycą | obiad, kolacja | wege | szybkie
Kaszotto z pęczaku z pieczarkami | obiad | wege
Kasza jaglana z jabłkiem i cynamonem | kolacja | wege
Jambalaya z kiełbasą i kurczakiem | obiad
Kurczak tikka masala z ryżem | obiad
Gołąbki bez zawijania — zapiekanka z kapusty, mięsa mielonego i ryżu | obiad
Ryż z tofu i warzywami w sosie sojowym | obiad, kolacja | wege
Bulgur z kurczakiem, cukinią i papryką z jednej patelni | obiad
Wątróbka drobiowa z cebulą i jabłkiem z ziemniakami purée | obiad
Wątróbka drobiowa w sosie śmietanowym z kaszą gryczaną | obiad
Risotto z kurczakiem i groszkiem | obiad
Pęczak z kiełbasą, kapustą i papryką | obiad
Curry z tofu i warzyw z mleczkiem kokosowym i ryżem | obiad | wege
Śledź w śmietanie z jabłkiem i ziemniakami | obiad, kolacja
Śledź z cebulką i ziemniakami w mundurkach | obiad, kolacja
Sałatka śledziowa z burakami, jabłkiem i jajkiem | kolacja
Placek po węgiersku z gulaszem wieprzowym | obiad
Kurczak w sosie koperkowym z ziemniakami | obiad
Ziemniaki zapiekane z kiełbasą, papryką i cebulą z jednej blachy | obiad
Kopytka z kiszoną kapustą i boczkiem | obiad
Pierogi (gotowe) zapiekane w sosie śmietanowym z serem | obiad
Racuchy z jabłkami | obiad, kolacja | wege
Naleśniki ze szpinakiem i fetą | obiad, kolacja | wege
Kluski kładzione z masłem i bułką tartą | obiad | wege
Kotlety z kaszy gryczanej z pieczarkami i sosem jogurtowym | obiad | wege
Ziemniaki z gzikiem (twarożek ze śmietaną i cebulką) | obiad, kolacja | wege
Schab duszony z jabłkami i cebulą z ryżem | obiad
Bitki wieprzowe w sosie cebulowym z kaszą gryczaną | obiad
Jajka w sosie musztardowym z ziemniakami | obiad | wege
Buraczki zasmażane z jajkiem sadzonym i ziemniakami | obiad | wege
Naleśniki z bananem i jogurtem | kolacja | wege
Kurczak w sosie musztardowo-miodowym z ziemniakami | obiad
Udka w sosie barbecue z pieczonymi ziemniakami | obiad
Fajitas z kurczakiem i papryką w tortilli | obiad, kolacja
Udka duszone w pomidorach z papryką i ryżem | obiad
Kurczak w sosie serowym z brokułem i ryżem | obiad
Nuggetsy z kurczaka z piekarnika z sosem jogurtowym i surówką | obiad, kolacja
Sałatka z kurczakiem, kuskusem i warzywami | kolacja
Kurczak w sosie paprykowym z kopytkami | obiad
Pierś z kurczaka faszerowana szpinakiem i fetą z ryżem | obiad
Sałatka gyros warstwowa z kurczakiem | kolacja
Enchiladas — zapiekane tortille z mięsem mielonym, fasolą i serem | obiad
Zapiekanka ziemniaczana z mięsem mielonym i warzywami (shepherd's pie) | obiad
Cukinia faszerowana mięsem mielonym i ryżem | obiad
Papryka faszerowana mięsem mielonym i ryżem | obiad
Pizza na gotowym cieście z kiełbasą i papryką | obiad, kolacja
Pizza margherita na gotowym cieście | obiad, kolacja | wege
Łosoś w sosie cytrynowo-śmietanowym z kaszą bulgur | obiad
Ryba po grecku z pieczywem | obiad, kolacja
Kotleciki z tuńczyka z ryżem i sałatką z ogórka | obiad, kolacja
Ryba w sosie koperkowym z ziemniakami | obiad
Curry rybne z mleczkiem kokosowym i ryżem | obiad
Łosoś teriyaki z ryżem i ogórkiem | obiad
Krewetki w sosie pomidorowym z czosnkiem i ryżem | obiad
Sałatka z wędzoną makrelą, ziemniakami i ogórkiem kiszonym | kolacja
Zapiekanka z ryby i ziemniaków w sosie serowym | obiad
Pasta z makreli w pomidorach na kanapki z ogórkiem | kolacja | szybkie
Wrap z tuńczykiem, kukurydzą i sałatą | kolacja | szybkie
Sałatka nicejska z tuńczykiem, jajkiem i ziemniakami | kolacja
Tofucznica z pomidorami i pieczywem | kolacja | wege | szybkie
Hummus domowy z pieczywem i warzywami | kolacja | wege | szybkie
Fasola po meksykańsku z ryżem (chili sin carne) | obiad | wege
Kotlety kalafiorowe z ziemniakami i surówką | obiad | wege
Zapiekanka z kaszy gryczanej z pieczarkami i serem | obiad | wege
Placki bananowe z jogurtem | kolacja | wege | szybkie
Sałatka z buraków, fety i jabłka | kolacja | wege | szybkie
Sałatka caprese z pieczywem | kolacja | wege | szybkie
Bruschetta z pomidorami i czosnkiem | kolacja | wege | szybkie
Tosty francuskie z jogurtem i bananem | kolacja | wege | szybkie
Twarożek z cebulką i ogórkiem na pieczywie | kolacja | wege | szybkie
Sałatka z ciecierzycą, pomidorami i ogórkiem | kolacja | wege | szybkie
Sałatka ziemniaczana z ogórkiem kiszonym i jajkiem | kolacja | wege
Pieczone warzywa z kaszą bulgur i fetą | obiad | wege
Tarta z cukinią i serem na cieście francuskim | obiad, kolacja | wege
Ziemniaki pieczone z sosem czosnkowym i surówką z kapusty | obiad, kolacja | wege
Pieczarki duszone w śmietanie z ziemniakami | obiad | wege
Jajecznica z pieczarkami i cebulką z pieczywem | kolacja | wege | szybkie
Sałatka z tortellini, szpinakiem i pomidorami | kolacja | szybkie
Kiełbaski smażone z cebulą i musztardą z pieczywem | kolacja | szybkie
---
Owsianka z jabłkiem i cynamonem | śniadanie | wege | szybkie | sprzęt: mikrofalówka lub kuchenka
Owsianka bananowa na mleku | śniadanie | wege | szybkie | sprzęt: mikrofalówka lub kuchenka
Owsianka na noc z jogurtem i mrożonymi owocami | śniadanie | wege | szybkie | sprzęt: bez gotowania (przygotuj wieczorem)
Jogurt z płatkami owsianymi, bananem i miodem | śniadanie | wege | szybkie | sprzęt: bez gotowania
Kanapki z szynką, serem i pomidorem | śniadanie, kolacja | szybkie | sprzęt: bez gotowania
Kanapki z serkiem wiejskim, ogórkiem i pomidorem | śniadanie, kolacja | wege | szybkie | sprzęt: bez gotowania
Kanapki z pastą z tuńczyka i kukurydzy | śniadanie, kolacja | szybkie | sprzęt: bez gotowania
Kanapki z twarogiem i dżemem | śniadanie | wege | szybkie | sprzęt: bez gotowania
Jajecznica z mikrofalówki z pomidorem i pieczywem | śniadanie | wege | szybkie | sprzęt: mikrofalówka
Omlet w kubku z szynką i serem | śniadanie | szybkie | sprzęt: mikrofalówka
Jajka sadzone na boczku z pieczywem i ogórkiem | śniadanie | szybkie | sprzęt: kuchenka
Jajka na miękko z pieczywem i pomidorem | śniadanie | wege | szybkie | sprzęt: kuchenka
Parówki z musztardą, pieczywem i ogórkiem kiszonym | śniadanie | szybkie | sprzęt: kuchenka lub mikrofalówka
Placuszki owsiane z bananem | śniadanie | wege | szybkie | sprzęt: kuchenka (patelnia)
Placki z twarogu (serniczki) z jogurtem i dżemem | śniadanie | wege | sprzęt: kuchenka (patelnia)
Ciepłe kanapki z serem i pomidorem | śniadanie, kolacja | wege | szybkie | sprzęt: piekarnik, airfryer lub mikrofalówka
Naleśniki z dżemem | śniadanie, kolacja | wege | sprzęt: kuchenka (patelnia)
Ziemniaki z mikrofalówki z tuńczykiem, kukurydzą i sosem jogurtowym | obiad, kolacja | sprzęt: mikrofalówka
Ziemniaki z mikrofalówki z kiełbasą, cebulką i ogórkiem kiszonym | obiad | sprzęt: mikrofalówka
Makaron z mikrofalówki z pesto i pomidorami | obiad, kolacja | wege | sprzęt: mikrofalówka
Makaron z mikrofalówki z tuńczykiem w sosie pomidorowym | obiad | sprzęt: mikrofalówka
Makaron z szynką, groszkiem i serem z mikrofalówki | obiad, kolacja | sprzęt: mikrofalówka
Ryż z mikrofalówki z mrożonymi warzywami i jajkiem | obiad, kolacja | wege | sprzęt: mikrofalówka
Burrito z fasolą, kukurydzą i serem z mikrofalówki | obiad, kolacja | wege | szybkie | sprzęt: mikrofalówka
Fasolka w sosie pomidorowym z kiełbasą z mikrofalówki, z pieczywem | obiad | szybkie | sprzęt: mikrofalówka
Zupa pomidorowa z ciecierzycą z mikrofalówki, z pieczywem | obiad, kolacja | wege | sprzęt: mikrofalówka
Kuskus z tuńczykiem, papryką i kukurydzą | obiad, kolacja | szybkie | sprzęt: tylko czajnik (wrzątek)
Kuskus z fetą, ogórkiem i pomidorami | obiad, kolacja | wege | szybkie | sprzęt: tylko czajnik (wrzątek)
---
Ryż smażony z krewetkami, jajkiem i groszkiem | obiad, kolacja | sprzęt: kuchenka
Curry z krewetkami na mleku kokosowym z ryżem | obiad | sprzęt: kuchenka
Krewetki smażone z czosnkiem i masłem, z bagietką | kolacja | szybkie | sprzęt: kuchenka
Spaghetti z owocami morza w sosie pomidorowym | obiad, kolacja | sprzęt: kuchenka
Makaron z owocami morza w sosie śmietanowym z czosnkiem | obiad | sprzęt: kuchenka
Risotto z owocami morza | obiad | sprzęt: kuchenka
Paella z owocami morza i kurczakiem | obiad | sprzęt: kuchenka
Kalmary smażone z czosnkiem i cytryną, z ryżem i sałatą | obiad, kolacja | sprzęt: kuchenka
Kalmary w sosie pomidorowym z makaronem | obiad | sprzęt: kuchenka
Makaron stir-fry z krewetkami, mrożonymi warzywami i sosem sojowym | obiad, kolacja | sprzęt: kuchenka
Tortille z krewetkami, sałatą i sosem czosnkowym | kolacja | szybkie | sprzęt: kuchenka (patelnia)
Sałatka z paluszkami krabowymi, kukurydzą, jajkiem i ryżem | kolacja | sprzęt: kuchenka (ryż i jajka)
Makaron z paluszkami krabowymi i groszkiem w sosie śmietanowym | obiad, kolacja | sprzęt: kuchenka
Zupa pomidorowa z owocami morza, z pieczywem | obiad, kolacja | sprzęt: kuchenka
Kuskus z krewetkami, cukinią i papryką | obiad, kolacja | szybkie | sprzęt: kuchenka (patelnia) i wrzątek z czajnika
Gnocchi z krewetkami i szpinakiem w sosie czosnkowo-maślanym | obiad, kolacja | szybkie | sprzęt: kuchenka
Zapiekanka makaronowa z owocami morza i serem | obiad | sprzęt: kuchenka i piekarnik lub airfryer
Krewetki pieczone z czosnkiem i papryką, z ryżem | obiad, kolacja | sprzęt: piekarnik lub airfryer, ryż na kuchence
Omlet z krewetkami i szpinakiem, z pieczywem | kolacja | szybkie | sprzęt: kuchenka (patelnia)
Kanapki z pastą z paluszków krabowych i jajka | śniadanie, kolacja | szybkie | sprzęt: kuchenka (jajka na twardo)
---
Kuskus z paluszkami surimi, ogórkiem i kukurydzą | obiad, kolacja | szybkie | sprzęt: tylko czajnik (wrzątek)
Wrap z paluszkami surimi, sałatą i sosem jogurtowym | kolacja | szybkie | sprzęt: bez gotowania
Krewetki z airfryera z czosnkiem i papryką, z bagietką | kolacja | szybkie | sprzęt: airfryer lub piekarnik
Kalmary z airfryera z kuskusem i sosem jogurtowym | obiad, kolacja | sprzęt: airfryer lub piekarnik, kuskus z wrzątku z czajnika
Krewetki w maśle czosnkowym z mikrofalówki, z pieczywem | kolacja | szybkie | sprzęt: mikrofalówka
Ryż z krewetkami i groszkiem z mikrofalówki | obiad, kolacja | sprzęt: mikrofalówka
Kuskus z owocami morza i pomidorami z mikrofalówki | obiad, kolacja | szybkie | sprzęt: mikrofalówka i wrzątek z czajnika
---
Tacos z serka wiejskiego z jajkiem sadzonym i pomidorem (trend z TikToka: serek wiejski wymieszany z jajkiem i zapieczony na cienkie placki jak tortille, na nich jajko sadzone i pomidor) | sniadanie, kolacja | wege | sprzęt: piekarnik lub airfryer (placki) i kuchenka (jajka)
Batat zapiekany z serem i kiełbasą (trend z TikToka „teacher's lunch”: miękki batat przekrojony wzdłuż, na nim plastry sera żółtego i podsmażona kiełbasa) | obiad, kolacja | sprzęt: mikrofalówka (batat ok. 8–10 minut) lub piekarnik
Zupa lazania z mięsem mielonym (trend z TikToka: lazania jako zupa — mięso mielone, passata, łamany makaron, na wierzch łyżka twarogu z mozzarellą) | obiad | sprzęt: kuchenka
Kremowa zupa pomidorowa z tortellini i szpinakiem (trend z TikToka: zupa z tortellini) | obiad | wege | sprzęt: kuchenka
Białe chili z kurczakiem, fasolą i kukurydzą, z pieczywem (trend z TikToka „white chicken chili”: biała fasola, kurczak, kremowe od serka topionego) | obiad | sprzęt: kuchenka
Ramen z masłem orzechowym i jajkiem (trend z TikToka: makaron z zupek chińskich w sosie z masła orzechowego, sosu sojowego, czosnku i chili) | obiad, kolacja | wege | szybkie | sprzęt: kuchenka (jajko), makaron z wrzątku z czajnika
Smash burger tacos (trend z TikToka: cienki placek mięsa mielonego rozgnieciony na tortilli na patelni, plaster sera, ogórki kiszone, sos burgerowy z majonezu i ketchupu) | obiad, kolacja | sprzęt: kuchenka
---
Gęsta sałatka z fasoli i ciecierzycy z fetą (trend z TikToka „dense bean salad”: dużo fasoli i ciecierzycy, warzywa w drobnej kostce, feta, winegret; mało liści) | obiad, kolacja | wege | sprzęt: bez gotowania
Pieczone steki z kapusty z ziemniakami i sosem czosnkowym (trend „cabbage-core”: grube plastry kapusty pieczone do zrumienienia brzegów, z czosnkiem i serem) | obiad | wege | sprzęt: piekarnik lub airfryer
Chrupiące gniecione ziemniaki z boczkiem, serem i sosem czosnkowym (trend z TikToka „smashed potatoes”: ugotowane ziemniaki rozgniecione i zapieczone na chrupko) | obiad, kolacja | sprzęt: kuchenka (gotowanie ziemniaków) i piekarnik lub airfryer
Kurczak z fetą i ostrym miodem, z ryżem (trend z TikToka „hot honey feta chicken”: kurczak pieczony z kostką fety i pomidorami, polany miodem z chili) | obiad | sprzęt: kuchenka (ryż) i piekarnik lub airfryer
Makaron z pieczoną fetą i pomidorami (trend z TikToka „baked feta pasta”: cała kostka fety pieczona z pomidorami i czosnkiem, rozgnieciona i wymieszana z makaronem) | obiad, kolacja | wege | sprzęt: kuchenka (makaron) i piekarnik lub airfryer
Jajka sadzone na peście z fetą, na grzankach (trend z TikToka „pesto eggs”: jajka smażone na łyżce pesto zamiast tłuszczu) | sniadanie, kolacja | wege | szybkie | sprzęt: kuchenka
Seafood boil z krewetkami, kiełbasą i ziemniakami w maśle czosnkowym (trend z TikToka: seafood boil w ostrych przyprawach w stylu cajun) | obiad | sprzęt: kuchenka
---
Pizza z chleba i jajek na patelni (trend z Instagrama „egg bread pan pizza”: kromki chleba na patelni zalane roztrzepanymi jajkami, na wierzch ser i pomidor, pod przykryciem) | sniadanie, kolacja | wege | szybkie | sprzęt: kuchenka
Kurczak „marry me” w kremowym sosie pomidorowym z makaronem (trend z TikToka: kurczak w sosie śmietanowym z pomidorami i serem; zamiast suszonych pomidorów koncentrat) | obiad | sprzęt: kuchenka
Grzanki z karmelizowaną cebulą i serem (trend z Instagrama „caramelised onion toast”: cebula duszona do słodyczy, na pieczywie zapieczona z serem pod przykryciem) | kolacja | wege | sprzęt: kuchenka
Słona deska na kolację: jajka, ser, ogórki kiszone i pieczywo (trend z TikToka: słony talerz przekąsek zamiast gotowania, tzw. „girl dinner”) | kolacja | wege | szybkie | sprzęt: kuchenka (jajka na twardo)
---
Jaglanka na mleczku kokosowym z mrożonymi owocami (bez glutenu i nabiału: kasza jaglana przelana wrzątkiem, ugotowana w wodzie z mleczkiem kokosowym, na wierzch podgrzane owoce i miód) | sniadanie | wege | sprzęt: kuchenka albo mikrofalówka
Ryż na mleczku kokosowym z bananem i cynamonem (bez glutenu i nabiału: ryż ugotowany na słodko w wodzie z mleczkiem kokosowym, z plasterkami banana) | sniadanie | wege | sprzęt: kuchenka
Omlet ze szpinakiem i pomidorami (bez glutenu i nabiału: jajka bez mleka i sera, smażone na oleju) | sniadanie | wege | szybkie | sprzęt: kuchenka
Smażone bataty z papryką i jajkiem sadzonym (bataty w kostce smażone z cebulą i papryką do miękkości, na wierzchu jajka sadzone; bez pieczywa i nabiału) | sniadanie | wege | sprzęt: kuchenka
Jajecznica na boczku z pomidorami (bez masła, mleka i pieczywa) | sniadanie | szybkie | sprzęt: kuchenka
Kasza gryczana z jajkiem sadzonym i pomidorami (wytrawna miska śniadaniowa bez glutenu i nabiału, z cebulką z patelni) | sniadanie | wege | sprzęt: kuchenka
Pieczone plastry batata z masłem orzechowym i bananem (plastry batata ok. 1 cm upieczone do miękkości jak grzanki, posmarowane masłem orzechowym, z bananem i cynamonem; bez glutenu i nabiału) | sniadanie | wege | sprzęt: piekarnik lub airfryer
Fasola w pomidorach z jajkiem sadzonym i parówkami (śniadanie po angielsku bez pieczywa i nabiału) | sniadanie | sprzęt: kuchenka
Jajka w kubku ze szpinakiem i pomidorem (roztrzepane jajka bez mleka i sera) | sniadanie | wege | szybkie | sprzęt: mikrofalówka
"""

SCHEMA_HINT = """{
 "recipes": [
  {
   "id": "slug-bez-polskich-znakow",
   "name": "Nazwa dania",
   "meal": lista z "sniadanie", "obiad", "kolacja" (np. ["sniadanie"] albo ["obiad","kolacja"]),
   "diet": "mieso" | "ryba" | "morze" | "wege" („morze”, gdy danie ma krewetki, owoce_morza, kalmary albo surimi),
   "time": łączny czas w minutach (liczba całkowita, max 60, realistycznie),
   "servings": 2,
   "level": "łatwe" | "średnie",
   "equipment": [["mikrofalowka", "kuchenka"]] (grupy sprzętu, patrz wymagania; [] = bez gotowania),
   "alt": {"kuchenka": "W garnku: ..."} (instrukcja dla każdego zamiennika; {} gdy grupy mają po jednym sprzęcie),
   "tags": ["krótkie tagi np. makaron, jednogarnkowe, meal-prep, piekarnik"],
   "ingredients": [
     {"id": "ID z listy", "qty": liczba w jednostce bazowej składnika, "amount": "ilość po ludzku, np. 1 cebula (ok. 120 g)", "optional": false}
   ],
   "pantry": ["olej", "sól", "pieprz", ...],
   "steps": ["Krok 1 ...", "Krok 2 ..."],
   "tip": "jedna praktyczna rada dla studenta (oszczędność, zamiennik, przechowywanie)"
  }
 ]
}"""


def ingredient_table():
    data = json.loads((ROOT / "app" / "data" / "ingredients.json").read_text(encoding="utf-8"))
    rows = []
    for it in data["items"]:
        extra = f", 1 szt ≈ {it['piece']} g" if it.get("piece") else ""
        rows.append(f"- {it['id']}: {it['name']} (jednostka: {it['unit']}{extra})")
    return "\n".join(rows)


def make_prompt(dishes):
    lines = "\n".join(f"{i+1}. {d}" for i, d in enumerate(dishes))
    return f"""Piszesz przepisy do darmowej aplikacji dla studentów: tanie, smaczne śniadania, obiady i kolacje z promocji w dyskontach.
Napisz po jednym przepisie dla każdego dania z listy (format linii: nazwa | posiłek | ewentualnie wege | ewentualnie „szybkie” = łącznie najwyżej 20 minut | ewentualnie sprzęt):
{lines}

Wymagania:
- Realistyczny łączny czas przygotowania (krojenie + gotowanie) NAJWYŻEJ 60 minut; podaj uczciwie. Śniadania zwykle do 15–20 minut.
- 2 porcje. Sprzęt: pole "equipment" to lista grup, a każda grupa to lista zamienników, z których wystarczy jeden.
  Identyfikatory: "kuchenka" (palnik: garnek, patelnia), "piekarnik", "mikrofalowka", "airfryer". Czajnika (wrzątek),
  miski, noża i zwykłych naczyń nie wpisuj — zakładamy, że są zawsze. Przykłady: tylko patelnia → [["kuchenka"]];
  makaron z garnka zapiekany → [["kuchenka"], ["piekarnik", "airfryer"]]; bez gotowania albo tylko wrzątek z czajnika → [];
  mikrofalówka albo garnek → [["mikrofalowka", "kuchenka"]]. Jeśli linia podaje sprzęt, trzymaj się go.
- Kroki opisują PIERWSZY sprzęt z każdej grupy. Dla każdego zamiennika (dalsze pozycje w grupie) dopisz w "alt" jedną
  krótką, konkretną instrukcję z czasem i mocą/temperaturą, np. {{"kuchenka": "W garnku: gotuj płatki z mlekiem 4–5 minut, mieszając."}}.
- Mikrofalówka: moc 800 W, naczynie do mikrofalówki (duża miska, żeby nie wykipiało), przykrycie talerzykiem, mieszanie
  w trakcie, podawaj czasy w minutach. Nigdy całych jajek w skorupce i nigdy surowego mięsa ani ryby — tylko wędliny,
  parówki, kiełbasa, tuńczyk z puszki. Roztrzepane jajka mieszaj co 30–45 sekund.
- Płatne składniki WYŁĄCZNIE z poniższej listy (pole "id" musi być dokładnie jednym z ID). Ilość "qty" podawaj w jednostce bazowej tego składnika (g, ml albo szt). Dla jajek, tortilli, bułek, bagietki, cytryny i sałaty jednostka to sztuki.
- Rzeczy z szafki (nie liczymy ich ceny) wpisz tylko do "pantry": sól, pieprz, olej, oliwa, cukier, mąka, bułka tarta, kostka rosołowa, suszone przyprawy i zioła, ocet, ketchup, musztarda, miód, woda, chili, curry, kurkuma, papryka mielona, oregano, majeranek, natka/koperek suszony.
- Nie używaj składników spoza listy i spoza szafki. Jeśli danie zwykle tego wymaga, zaproponuj zamiennik z listy.
- Kroki: 4–9 krótkich, konkretnych kroków po polsku, z czasami (np. "smaż 5 minut"). Bez lania wody.
- Porcje i ilości jak dla dwóch głodnych osób (np. 200 g suchego makaronu na 2 porcje, 150 g ryżu na 2 porcje, 300 g mięsa na 2 porcje;
  śniadanie: np. 100 g płatków owsianych, 4 jajka albo 4–6 kromek chleba (ok. 200–250 g) na 2 porcje).
- Nie pisz w krokach ani w radzie o liście składników („nie ma na liście”) — to wewnętrzna instrukcja, nie dla czytelnika.

Lista składników (id: nazwa (jednostka)):
{ingredient_table()}

Zwróć WYŁĄCZNIE poprawny JSON w formacie:
{SCHEMA_HINT}"""


def parse_json(text):
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start = text.find("{")
    end = text.rfind("}")
    return json.loads(text[start:end + 1])


def draft(batch_no, dishes, attempts=4):
    out = OUT / f"batch_{batch_no:02d}.json"
    if out.exists():
        return f"batch {batch_no}: już jest"
    body = {
        "model": "auto",
        "messages": [{"role": "user", "content": make_prompt(dishes)}],
        "max_tokens": 32000,
        "temperature": 0.4,
    }
    last = None
    for a in range(attempts):
        try:
            r = requests.post(LLM_URL, json=body, timeout=600)
            j = r.json()
            if "choices" not in j:
                raise RuntimeError(str(j)[:300])
            data = parse_json(j["choices"][0]["message"]["content"])
            n = len(data.get("recipes", []))
            if n < len(dishes) - 1:
                raise RuntimeError(f"za mało przepisów: {n}/{len(dishes)}")
            out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
            return f"batch {batch_no}: {n} przepisów ({j.get('model')})"
        except Exception as e:  # noqa: BLE001 - retry on anything
            last = e
            time.sleep(10 * (a + 1))
    return f"batch {batch_no}: BŁĄD {last}"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    src = sys.argv[1] if len(sys.argv) > 1 else None
    text = pathlib.Path(src).read_text(encoding="utf-8") if src else DISHES
    # Linia „---” zaczyna nową serię partii, żeby niepełna ostatnia partia poprzedniej serii nie wchłonęła nowych dań.
    sections = [[l.strip() for l in sec.splitlines() if l.strip()] for sec in re.split(r"(?m)^---\s*$", text)]
    batches = [sec[i:i + 7] for sec in sections for i in range(0, len(sec), 7)]
    with cf.ThreadPoolExecutor(max_workers=3) as ex:
        for msg in ex.map(lambda p: draft(p[0] + 1, p[1]), enumerate(batches)):
            print(msg, flush=True)


if __name__ == "__main__":
    main()
