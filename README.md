# Reactor Lens

**See inside every feedback loop.** — [日本語](README.ja.md)

Reactor Lens is a pressurized water reactor that runs in your browser. Step it forward and back in time, and see how reactivity, temperature and pressure push on each other to set its power. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which steps through a Z80 CPU one instruction at a time, [Watch Lens](https://github.com/rex0220/watch-lens), which steps through a mechanical watch one beat at a time, and [Engine Lens](https://github.com/rex0220/engine-lens), which steps through an engine by crank angle.

> **This is a simple calculation for learning. It cannot be used to judge the safety of a real reactor, or to run one.** It does not deal with real power plants, or with accidents that have happened. It does not argue for or against nuclear power. It only explains how a reactor works.

**Try it:** <https://rex0220.github.io/reactor-lens/>

![The screen 6 seconds after the rods were pulled a little: on the left, the core, pressurizer, steam generator, turbine and condenser joined by pipes; on the right, an explanation of why thermal power peaked at 108.6%, bars for the parts of reactivity, the power waveform and a table of the heat balance](docs/images/peak-en.png)

## What you can do

- **Go forward and back.** `Step` goes on to the next mark of the length you choose (0.1 s, 1 s, 1 min, 10 min or 1 h), and `Step Back` returns, with every value exactly as it was. `Next event` goes on until just before a scheduled operation, or until something like a scram happens. `Run` keeps going at 1 to 1000 times real time. The history slider jumps to any of the last 20,000 records.
- **Read what happened.** With each move, a short text built from the calculated values tells you how thermal power changed, what changed reactivity the most, and where heat is building up.
- **Compare three figures.** The plant, the parts of reactivity and the waveform always show the same moment. In the parts of reactivity, bars show which way the rods, the Doppler effect and the moderator effect push the power, and how hard. In the experiments that calculate xenon and boron, those two have bars as well.
- **Change things on the way.** Move the rods, change the turbine load, stop the pump, or scram. In the experiments that calculate xenon and boron, you can change the boron concentration too. You can also switch the automatic scram off and see what comes next.
- **Rebuild and compare.** Change the Doppler and moderator coefficients, or take the decay heat away, restart, and see the values before and after side by side, at the same time on the clock. Values that differ from the standard are always listed, and you can restore them one by one.
- **Return to the moment that matters.** `Just before` takes you back to the record right before the section in which the reactor scrammed, the relief valve opened, or the calculated range ended.
- **Share a moment.** `Copy URL` makes a link that opens the same reactor at the same time, in the same view. If there is an earlier record when you copy it, the link includes the one just before, so you can press `Step Back` once.
- **Read the guide.** `?` in the top right opens a guide with first steps, an explanation of the screen, reactor terms and what is calculated. The reactor keeps running while you read.

The interface is in English and Japanese.

## Seven experiments

| Experiment | What to look for |
|---|---|
| Steady full power | The 3,000 MW of heat made balances the heat taken out, and reactivity stays at 0. Of it, 1,000 MW becomes electricity, and the other 2,000 MW leaves through the condenser |
| Pull the rods a little | Thermal power rises to 108.6%, but the fuel and the water warm up, reactivity falls, and power returns to 100.0%. What changes is the temperature |
| Sudden load drop | The turbine load goes down to 90%. The rods do not move, yet thermal power falls to 90.0% too |
| Pump stops | The reactor scrams 1.13 s later. Fission stops, but after 1 hour decay heat still gives 40 MW, and a flow driven by warm water rising keeps carrying it away |
| Xenon after shutdown | After a scram, xenon, which absorbs neutrons, builds up. From 2.8 hours to 15.7 hours, the reactor could not go critical even with all rods out |
| A day at lower load | After the load goes down to 90%, thermal power stays at 90.0%, yet the mean temperature of the primary water moves from 306.8 ℃ at 4 hours to 313.4 ℃ at 1 day. The change in temperature cancels the rise and fall of xenon |
| Dilute the boron | The boron dissolved in the water is diluted from 800 ppm to 790 ppm over 6.3 minutes. Reactivity goes up, but thermal power returns to 100.0%. What changes is the temperature |

The last three calculate xenon and boron too.

![Pull the rods a little, at 10 minutes: on the left, the waveform of thermal power rising to a peak and returning to 100%; on the right, an explanation that the reactor is steady and only the temperature has changed, the plant, the parts of reactivity with the rods, Doppler and the moderator cancelling out, and a table of the heat balance](docs/images/settled-en.png)

![Xenon after shutdown, at 24 hours: on the left, the waveforms of xenon building up and then falling, and of the reactivity with all rods out going under 0 and coming back; on the right, an explanation that pulling out all the rods can make the reactor critical, the plant, the parts of reactivity with xenon and boron, and a table of the heat balance](docs/images/pit-en.png)

## What is real and what is not

- The motion and the numbers on the screen are calculated: how the neutrons multiply, the heat of the fuel and the water, the pressure in the pressurizer, and the flow driven by the pump and by warm water rising.
- Some of the values that define the reactor have a source, and some are **placeholder values** of the right size. It does not reproduce a real reactor. For the list of placeholder values, press `?` and open “About the calculation”.
- The core is treated as 1 point. Differences in power and temperature from place to place in the core are not calculated.
- Automatic rod control is not calculated. A real pressurized water reactor uses the rods and boron to match the primary temperature to the power. Here nothing does that. In the experiments that do not calculate xenon, the temperature stays high after the load drops. In those that do, it then moves over many hours, and can go below where it started.
- Xenon and boron are calculated in three experiments only. They are not calculated in the other four, so the longer you go on, the more those differ from a real reactor.
- Samarium, which absorbs neutrons as xenon does, xenon building up on one side of the core, the delay before added boron mixes in, and fuel burnup are not included. The moderator coefficient and the effect of boron stay the same at any concentration of boron.
- The time the water takes to go around the primary side, the heat stored in the metal, the heat from the pump, and the change of specific heat with temperature are not included.
- The electric output is set to 33.3% of the heat the turbine uses.
- The calculation ends when the primary water boils, the pressure reaches the point where the safety valves open, the pressurizer has almost no water or almost no steam left, reactivity reaches 650 pcm, or the mean fuel temperature reaches 1,500 ℃. What comes after that, such as damage to the core or the movement of radioactive material, is not calculated.
- In the plant figure, the shapes and sizes, the speed of the marks in the pipes, and the positions of the rods while they fall are schematic.
- Only a pressurized water reactor is included for now.

Everything runs in your browser. The state and the settings of the reactor are not sent to a server. Only your choice of language is remembered by the browser. It has been checked in Chrome on macOS.

## Sources of the values

| Values | Source |
|---|---|
| The shares and speeds of the 6 groups of delayed neutrons | [LA-11534-T](https://www.osti.gov/servlets/purl/6187550), table E-I (uranium-235) |
| The 9 groups of decay heat | Fitted to the table of ANS-5.1 (1973), taken from appendix 2 of [a paper by Garland](https://www.nuceng.ca/papers/decayhe1b.pdf) |
| The temperature and heat capacity of the fuel, the Doppler coefficient, the amounts of water in the primary side and the pressurizer, the effect and fall of a scram, and the pressure of the safety valves | Taken or worked out from [NEA/NSC/DOC(99)8](https://www.oecd-nea.org/upload/docs/application/pdf/2019-12/nsc-doc99-8.pdf) |
| The pressures for the automatic scram, the opening of the relief valve, the spray and the heater | [NRC training manual, section 10.2](https://www.nrc.gov/docs/ML1122/ML11223A287) |
| The opening temperature of the dump valve | Set to the temperature at which the plant waits at 0 power in the [NRC training manual, section 1.2](https://www.nrc.gov/docs/ML1122/ML11223A195.pdf) |
| The half-lives of iodine and xenon, the shares made by fission, the effect of xenon in balance, and how fast it is used up by absorbing neutrons | Taken from, or fitted to the figures of, the [NRC training manual, section 2.1](https://www.nrc.gov/docs/ml1122/ml11223a207.pdf) |
| The effect of boron | Chosen from the range in [chapter 4 of a design report](https://www.nrc.gov/docs/ml1034/ml103480532.pdf) of a pressurized water reactor submitted to the NRC |
| How fast boron is diluted and added | Worked out from the flows in the [NRC training manual, section 4.1](https://www.nrc.gov/docs/ML0230/ML023030495.pdf) |
| Properties of water and steam | [IAPWS-IF97](https://iapws.org/documents/release/IF97-Rev) |

Each value, and the list of placeholder values, is in appendix A.1 of [docs/architecture.md](docs/architecture.md) (in Japanese).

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
