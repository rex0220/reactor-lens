# Reactor Lens

**See inside every feedback loop.** — [日本語](README.ja.md)

Reactor Lens runs a pressurized water reactor or a boiling water reactor in your browser. Step it forward and back in time, and see how reactivity, temperature and pressure push on each other to set its power. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which steps through a Z80 CPU one instruction at a time, [Watch Lens](https://github.com/rex0220/watch-lens), which steps through a mechanical watch one beat at a time, and [Engine Lens](https://github.com/rex0220/engine-lens), which steps through an engine by crank angle.

> **This is a simple calculation for learning. It cannot be used to judge the safety of a real reactor, or to run one.** It does not deal with real power plants, or with accidents that have happened. It does not argue for or against nuclear power. It only explains how a reactor works.

**Try it:** <https://rex0220.github.io/reactor-lens/>

![The screen 6 seconds after the rods were pulled a little: on the left, the core, pressurizer, steam generator, turbine and condenser joined by pipes; on the right, an explanation of why thermal power peaked at 108.6%, bars for the parts of reactivity, the power waveform and a table of the heat balance](docs/images/peak-en.png)

## What you can do

- **Go forward and back.** `Step` goes on to the next mark of the length you choose (0.1 s, 1 s, 1 min, 10 min or 1 h), and `Step Back` returns, with every value exactly as it was. `Next event` goes on until just before a scheduled operation, or until something like a scram happens. `Run` keeps going at 1 to 1000 times real time. The history slider jumps to any of the last 20,000 records.
- **Start with something to try.** When you choose an experiment, the explanation begins with what to press and what to look at. `More in the guide` opens the guide at that experiment.
- **Read what happened.** With each move, a short text built from the calculated values tells you how thermal power changed, what changed reactivity the most, and where heat is building up. In the startup experiments, until heat begins to come out, it tells you how many times the start the neutrons have reached, and the estimated rod position for criticality. In the experiments that calculate automatic rod control, it tells you how far the rods moved, and why.
- **Compare three figures.** The plant, the parts of reactivity and the waveform always show the same moment. In the parts of reactivity, bars show which way the rods, the Doppler effect and the moderator effect (the voids, in a boiling water reactor) push the power, and how hard. In the experiments that calculate xenon and boron, those two have bars as well. In the startup experiments, the waveform shows fission power on a scale where each line is 10 times the one below. In the experiments that calculate automatic rod control, it shows the water temperature, its target and the rod position.
- **Change things on the way.** Move the rods, or scram. In the pressurized water reactor, change the turbine load and the pump. In the boiling water reactor, change the recirculation flow and the turbine valve. In the experiments that calculate xenon and boron, you can change the boron concentration too. In the experiments where the rods move automatically, you can turn that off and move them by hand. You can also switch the automatic scram off and see what comes next.
- **Rebuild and compare.** Change the Doppler and moderator coefficients (Doppler and void, in a boiling water reactor), or take the decay heat away, restart, and see the values before and after side by side, at the same time on the clock. Values that differ from the standard are always listed, and you can restore them one by one.
- **Return to the moment that matters.** `Just before` takes you back to the record right before the section in which the reactor scrammed, the relief valve opened, the calculated range ended, or automatic control moved the rods all the way in or out.
- **Share a moment.** `Copy URL` makes a link that opens the same reactor at the same time, in the same view. If there is an earlier record when you copy it, the link includes the one just before, so you can press `Step Back` once.
- **Read the guide.** `?` in the top right opens a guide with first steps, an explanation of the screen, reactor terms and what is calculated. The reactor keeps running while you read.

The interface is in English and Japanese.

## Experiments

### Eleven experiments with a pressurized water reactor

A pressurized water reactor keeps the water in the core under high pressure, so that it carries the heat without boiling. That heat turns other water into steam, which turns the turbine.

| Experiment | What to look for |
|---|---|
| Steady full power | The 3,000 MW of heat made balances the heat taken out, and reactivity stays at 0. Of it, 1,000 MW becomes electricity, and the other 2,000 MW leaves through the condenser |
| Pull the rods a little | Thermal power rises to 108.6%, but the fuel and the water warm up, reactivity falls, and power returns to 100.0%. What changes is the temperature |
| Sudden load drop | The turbine load goes down to 90%. The rods do not move, yet thermal power falls to 90.0% too |
| Pump stops | The reactor scrams 1.13 s later. Fission stops, but after 1 hour decay heat still gives 40 MW, and a flow driven by warm water rising keeps carrying it away |
| Xenon after shutdown | After a scram, xenon, which absorbs neutrons, builds up. From 2.8 hours to 15.7 hours, the reactor could not go critical even with all rods out |
| A day at lower load | After the load goes down to 90%, thermal power stays at 90.0%, yet the mean temperature of the primary water moves from 306.8 ℃ at 4 hours to 313.4 ℃ at 1 day. The change in temperature cancels the rise and fall of xenon |
| Dilute the boron | The boron dissolved in the water is diluted from 800 ppm to 790 ppm over 6.3 minutes. Reactivity goes up, but thermal power returns to 100.0%. What changes is the temperature |
| Approach criticality | From a reactor that is shut down, the rods come out in 3 stages. Each time, the neutrons rise and then settle again, at 1.90, 2.87 and 4.44 times the start. The rod position for criticality estimated from there goes from 15.8% to 42.2% and 42.7%, close to the true position of 42.6% |
| Pass criticality | From the same reactor, the rods come out without a stop, slightly past critical. The neutrons grow 10 times about every 6 minutes, yet thermal power at 20 minutes is still 0.0060% of rated power. Then heat begins to come out, the fuel and the water warm up, reactivity falls, and at 1 hour power has almost settled at 2.2% of rated power |
| Rods on automatic | When the load goes down to 90%, the rods go in on their own, from 20.0% to 23.6%, and the primary water settles at 306.7 ℃, close to the target of 306.4 ℃. Start again with automatic control off, and thermal power is the same 90.0%, but the water stays up at 311.8 ℃ |
| Overnight load dip | The load goes down to 50%, and back up to 100% after 8 hours. During the night, the rods come out as xenon builds up, so in the morning they are soon all the way out. The water falls 15.2 ℃ below the target, and for 46 minutes the turbine cannot meet the load |

The last two move the rods automatically, and the two before them are the startup experiments. The startup experiments start from a reactor that has been shut down for a long time, with the temperature and the pressure still high. The other nine start from a reactor running at rated power. The three just before the startup experiments, and the very last one, calculate xenon and boron too.

![Pull the rods a little, at 10 minutes: on the left, the waveform of thermal power rising to a peak and returning to 100%; on the right, an explanation that the reactor is steady and only the temperature has changed, the plant, the parts of reactivity with the rods, Doppler and the moderator cancelling out, and a table of the heat balance](docs/images/settled-en.png)

![Xenon after shutdown, at 24 hours: on the left, the waveforms of xenon building up and then falling, and of the reactivity with all rods out going under 0 and coming back; on the right, an explanation that pulling out all the rods can make the reactor critical, the plant, the parts of reactivity with xenon and boron, and a table of the heat balance](docs/images/pit-en.png)

![Pass criticality, at 1 hour: on the left, the waveforms of fission power, which climbs in a straight line on a scale where each line is 10 times the one below and then levels off at 2.2% of rated power, and of the total reactivity, which goes slightly over 0 and then falls back to nearly 0; on the right, an explanation that the fuel and the water warmed up and reactivity fell, the plant, the parts of reactivity and a table of the heat balance](docs/images/startup-en.png)

![Overnight load dip, at 24 hours: on the left, the waveforms of the primary water temperature, which follows a target that moves with the load and falls far below it only in the morning, and of the rods, which come out during the night, are all the way out in the morning, and then go in again; on the right, an explanation of why automatic control is not moving the rods, the plant, the parts of reactivity with xenon and boron, and a table of the heat balance](docs/images/night-en.png)

### Four experiments with a boiling water reactor

A boiling water reactor boils water in the core and turns the turbine with that steam. Reactivity changes when the steam bubbles in the core, called voids, grow or shrink.

| Experiment | What to look for |
|---|---|
| Steady full power | The heat made balances the heat taken out, and neither the pressure nor the voids move. 35.4% of the core is voids, and reactivity stays at 0 |
| Lower the core flow | When the water pushed through the core goes from 100% to 60%, there are more voids and reactivity falls. The rods do not move, yet thermal power settles at 67.7% |
| Pressure control off | When the turbine valve closes to 95%, the pressure rises, the voids shrink, and thermal power goes up instead. The reactor scrams on high pressure 22.38 s after the valve starts to close. Thermal power is highest shortly before that, at 108.9% |
| Positive void effect | An imaginary reactor in which more voids raise reactivity. Pull the rods just a little, from 15% to 14.5%, and power keeps rising until the reactor scrams 8.85 s later. With the void coefficient back at its negative standard value, the same operation settles at 100.8% |

![Pressure control off, at the moment of the scram: on the left, the reactor with voids in its core, the recirculation pump, turbine and condenser joined by pipes; on the right, an explanation that steam built up, the pressure rose, the voids shrank and reactivity went up, bars for the rods, Doppler and the voids, the power waveform and a table of the heat balance](docs/images/bwr-en.png)

## What is real and what is not

- The motion and the numbers on the screen are calculated: how the neutrons multiply, and the heat of the fuel and the water. For the pressurized water reactor, so are the pressure in the pressurizer, and the flow driven by the pump and by warm water rising. For the boiling water reactor, so are the reactor pressure and the void fraction.
- Some of the values that define the reactor have a source, and some are **placeholder values** of the right size. It does not reproduce a real reactor. For the list of placeholder values, press `?` and open “About the calculation”.
- The core is treated as 1 point. Differences in power and temperature from place to place in the core are not calculated.
- The rods move automatically only in the last two experiments with the pressurized water reactor. A real plant uses the rods and boron to match the primary temperature to the power. In the other experiments, nothing does that. Among them, in the experiments that do not calculate xenon, the temperature stays high after the load drops. In those that do, it then moves over many hours, and can go below where it started.
- Automatic rod control does not include automatic control of boron, the delay in measuring the temperature and the circuit that makes up for it, the rule for how deep the rods may go, or the difference in power between the top and the bottom of the core that the rods cause.
- Xenon and boron are calculated in four experiments only, all with the pressurized water reactor. They are not calculated in its other seven, or in the four with the boiling water reactor, so the longer you go on, the more those differ from a real reactor.
- Samarium, which absorbs neutrons as xenon does, xenon building up on one side of the core, the delay before added boron mixes in, and fuel burnup are not included. The moderator coefficient and the effect of boron stay the same at any concentration of boron.
- The startup experiments calculate a pressurized water reactor that has been shut down hot for a long time, up to a power of about 10%. Heating up from room temperature, going on from there to rated power, restarting soon after a scram, and the startup of a boiling water reactor are left out. The strength of the neutron source is a placeholder value, and is always the same. The shutdown rods are taken to be out before the startup. The heat from the pump is not included, so with a load of 0, the water does not warm up until heat begins to come out.
- For the pressurized water reactor, the time the water takes to go around the primary side and the change of specific heat with temperature are not included. The heat stored in the metal and the heat from the pump are not included for either type.
- For the boiling water reactor, the water level, the differences in voids from place to place in the core, the time pressure waves take to travel, the change in temperature of the water entering the core, and the change of the void coefficient with the void fraction and fuel burnup are not calculated. A sudden closing of the turbine valve, and swings in power at low flow, are left out.
- For the boiling water reactor, how much the voids shrink when the pressure changes was fitted to the power peak of a published test. A good fit does not prove that the formulas are right.
- The electric output is set to 33.3% of the heat the turbine uses. In the boiling water reactor, after a scram, while the steam is under 25% of the rated amount, it goes to the condenser and not through the turbine, and the output is 0.
- The calculation ends when reactivity reaches 650 pcm, the mean fuel temperature reaches 1,500 ℃, or the pressure reaches the point where the safety valves open. For the pressurized water reactor, it also ends when the primary water boils, or when the pressurizer has almost no water or almost no steam left. For the boiling water reactor, it also ends when the pressure falls to 6.00 MPa. What comes after that, such as damage to the core or the movement of radioactive material, is not calculated.
- In the plant figure, the shapes and sizes and the speed of the marks in the pipes are schematic. So are the positions of falling rods in the pressurized water reactor, and the water surface and the larger bubbles near the top in the boiling water reactor.

Everything runs in your browser. The state and the settings of the reactor are not sent to a server. Only your choice of language is remembered by the browser. It has been checked in Chrome on macOS.

## Sources of the values

| Values | Source |
|---|---|
| The shares and speeds of the 6 groups of delayed neutrons | [LA-11534-T](https://www.osti.gov/servlets/purl/6187550), table E-I (uranium-235) |
| The 9 groups of decay heat | Fitted to the table of ANS-5.1 (1973), taken from appendix 2 of [a paper by Garland](https://www.nuceng.ca/papers/decayhe1b.pdf) |
| For the pressurized water reactor: the temperature and heat capacity of the fuel, the Doppler coefficient, the amounts of water in the primary side and the pressurizer, the effect and fall of a scram, and the pressure of the safety valves | Taken or worked out from [NEA/NSC/DOC(99)8](https://www.oecd-nea.org/upload/docs/application/pdf/2019-12/nsc-doc99-8.pdf) |
| For the pressurized water reactor: the pressures for the automatic scram, the opening of the relief valve, the spray and the heater | [NRC training manual, section 10.2](https://www.nrc.gov/docs/ML1122/ML11223A287) |
| The automatic scram at a fission power of 25%, used only in the startup experiments | [NRC training manual, section 12.2](https://www.nrc.gov/docs/ML1122/ML11223A301.pdf) |
| The opening temperature of the dump valve | Set to the temperature at which the plant waits at 0 power in the [NRC training manual, section 1.2](https://www.nrc.gov/docs/ML1122/ML11223A195.pdf) |
| For automatic rod control: the differences at which the rods start and stop, the ratio of their speeds, how strongly the mismatch counts, the range of the load, and a load that changes by 5% per minute | [NRC training manual, section 8.1](https://www.nrc.gov/docs/ML1122/ML11223A250.pdf) |
| The half-lives of iodine and xenon, the shares made by fission, the effect of xenon in balance, and how fast it is used up by absorbing neutrons | Taken from, or fitted to the figures of, the [NRC training manual, section 2.1](https://www.nrc.gov/docs/ml1122/ml11223a207.pdf) |
| The effect of boron | Chosen from the range in [chapter 4 of a design report](https://www.nrc.gov/docs/ml1034/ml103480532.pdf) of a pressurized water reactor submitted to the NRC |
| How fast boron is diluted and added | Worked out from the flows in the [NRC training manual, section 4.1](https://www.nrc.gov/docs/ML0230/ML023030495.pdf) |
| For the boiling water reactor: the temperature and heat capacity of the fuel, the neutron generation time, the share of steam at the core outlet, the amount of water, the starting position of the rods and how they move in a scram, and the relief, safety and bypass valves. Also the test to which the void fraction, and how easily the voids shrink, were fitted | Taken or worked out from [NEA/NSC/DOC(2001)1](https://www.oecd-nea.org/upload/docs/application/pdf/2019-12/nsc-doc2001-1.pdf) |
| For the boiling water reactor: the Doppler and void coefficients, and the rated pressure | [NRC training manual for boiling water reactors, section 1.7](https://www.nrc.gov/docs/ML1125/ML11258A296.pdf) |
| For the boiling water reactor: the range of the pressure control | [NRC training manual for boiling water reactors, section 3.2](https://www.nrc.gov/docs/ML1125/ML11258A318.pdf) |
| For the boiling water reactor: the conditions for the automatic scram | [NRC training manual for boiling water reactors, section 7.3](https://www.nrc.gov/docs/ML1125/ML11258A345.pdf) |
| Properties of water and steam | [IAPWS-IF97](https://iapws.org/documents/release/IF97-Rev) |

Each value, and the list of placeholder values, is in appendix A.1 (pressurized water), section 7.2 (boiling water), section 8.2 (startup) and section 9.2 (automatic rod control) of [docs/architecture.md](docs/architecture.md) (in Japanese).

## Other simulators

There are other reactor simulators. If you want to run a plant from the operator's seat, try [Reactor Dynamics](https://github.com/TH462/Reactor-Dynamics), which runs in the browser, or the [IAEA education simulators](https://www.iaea.org/topics/nuclear-power-reactors/nuclear-reactor-simulators-for-education-and-training), which run on a PC.

Reactor Lens is not for practicing plant operation. It is for finding out why the power changed: you step forward and back by a set time, and read what moved the reactivity, and by how much, side by side in pcm.

## Development

You need Node.js 22.12 or later, except 23 and 25.

```sh
npm install
npm run dev        # development server
npm run typecheck
npm run lint
npm test
npm run build
```

The calculation in `src/engine/` is TypeScript without the DOM, so it also runs in Node.js. Reactors are defined in JSON ([`src/samples/`](src/samples/)).

The requirements are in [docs/requirements.md](docs/requirements.md) and the design is in [docs/architecture.md](docs/architecture.md) (both in Japanese).

## License

[MIT](LICENSE). The licenses of the bundled libraries are on the site ([React](https://rex0220.github.io/reactor-lens/third-party-licenses.md), [Tailwind CSS](https://rex0220.github.io/reactor-lens/tailwindcss-license.txt)).
