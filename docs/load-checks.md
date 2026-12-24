# Size warnings and load estimates

The panel page points out sizes that don't fit together and estimates how loaded
a panel is. Warnings never stop anything from being saved.

**These are rough guidance, not a code load calculation.** They only know what
has been entered, and they can't see wire sizes. An electrician should do the
calculation before a large load is added or a breaker's size is changed.

The rules are in `app/utils/load-checks.ts`. They follow the 2023 National
Electrical Code (NEC). Local rules and other editions differ. The NEC itself
isn't free to quote, so the sources below are articles that explain it.

## Warnings

| Check                                                               | Based on                                                                                                                                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A feeder is bigger than the rating of the panel it feeds            | [408.36][408]: a panel's overcurrent device can't be rated higher than the panel. It may be in the panel or ahead of it, so a main breaker in the subpanel can make this fine |
| A breaker is bigger than the panel it is in                         | Not a code rule. One of the two sizes is probably entered wrong                                                                                                               |
| One fixture draws more than its breaker's size                      | [210.23][210]: a load can't exceed the circuit's rating. Household ranges count at 8 kW up to 12 kW, plus 5% for each kW above ([Table 220.55][range])                        |
| An EV charger or tank water heater is over 80% of its breaker       | They run for hours, so their circuits are sized at 125% of the load ([625][ev], [422.13][heater])                                                                             |
| A breaker's fixtures together draw more than its size (a note only) | The same 210.23 limit, but it only matters if they all run at once                                                                                                            |
| A light is on a breaker over 20A                                    | [210.23][210]: in homes, 30A and larger circuits aren't for lighting                                                                                                          |

These use only the watts that were entered. The light, range, EV charger and
water heater checks recognise the fixture by its name.

Adding up the breakers in a panel and comparing that with the panel's rating is
left out on purpose. The total is normally higher, and it says nothing about the
load.

## Load estimate

A panel's load includes every panel it feeds. It is compared with the panel's
rating, or with its feeder breaker if that is smaller. Amps are watts ÷ 240,
which assumes the 120 V loads are shared evenly between the two legs.

**Main panels with a floor area** (100A or more, not fed by another panel) use
the [optional method in 220.82][load]:

1. Add 3 W per square foot, 1,500 W each for two kitchen circuits and a laundry
   circuit, and every known load except heating and cooling. EV chargers count
   at 125%.
2. Count the first 10,000 W in full and 40% of the rest.
3. Add all heating and cooling in full. The code counts only the larger of the
   two, so this errs high.

The [2026 NEC][2026] moves this to 120.82 and counts 2 W per square foot and the
first 8,000 W in full, which gives a lower figure. The older, higher one is used
here.

**Every other panel** shows the connected load: everything we know of, as if it
were all on at once.

Fixtures whose breaker isn't known yet are listed but not counted, since they
could be on any panel.

### Typical sizes

When a fixture has no watts, some appliances are counted at a typical figure,
which the page lists. These are the top of the ranges published by [Penn
State][psu] and [Lawrence Berkeley National Laboratory][lbnl]. Ranges, dryers
and water heaters are only guessed on 2-pole breakers, since on a single pole
they are likely to be gas.

Heating, cooling and EV chargers are never guessed. They are the biggest loads
and vary the most, so they are listed as not counted until their watts are
entered.

[408]: https://www.ecmweb.com/qa/code-qa-panelboard-overcurrent-protection
[210]:
	https://villageofschillerpark.com/DocumentCenter/View/350/Section-210-NEC-2005
[range]:
	https://open-exam-prep.com/study-guides/mi-electrician/load-calculations-services-feeders/appliance-cooking-loads
[ev]:
	https://getneocharge.com/a/blog/nec-625-continuous-load-125-percent-rule-ev-charging
[heater]:
	https://www.ecmweb.com/national-electrical-code/qa/article/20899335/code-qa-electric-water-heaters
[load]:
	https://www.ecmweb.com/national-electrical-code/code-basics/article/21212489/dwelling-load-calculations-per-the-national-electrical-code
[2026]:
	https://open-exam-prep.com/study-guides/mn-electrician/ch06-load-calculations/optional-method-calculations
[psu]: https://courses.ems.psu.edu/egee102/node/2387
[lbnl]:
	https://homes.lbl.gov/sites/default/files/2026-02/LBNL_low_power_recommendations_for_builders_guide_20260205.pdf
