// 見どころの下書き（15 の実験 × 2 つの言語。設計書 10.2、付録 I）。使い捨て。製品の文の正本は src/text/
export const HEAD={ja:'見どころ: ',en:'Try this: '};
/** 先の記録が残っているとき（始めまで戻したとき）の、頭の言葉（6-1-01） */
export const AFTER={ja:'見どころ（[Reset] の後で）: ',en:'After [Reset], try this: '};
export const MORE={ja:'ここに出ていない操作は、[ほかの操作] を押すと出ます。',en:'Controls you do not see are under [More controls].'};
export const BUTTON={ja:'案内でくわしく',en:'More in the guide'};
export const TEXTS={
'steady-1':['[制御棒]・[負荷]・[ポンプ] のどれかを動かしてから、[次のできごとまで] を押します。[熱出力] と温度が、どう変わるかを見てください。','Move [Rods], [Load] or [Pump], then press [Next event]. See how [Thermal power] and the temperatures change.'],
'rod-out-1':['[1 区間] で [10 分] を選び、[Step] を 2 回押します。制御棒を少し抜くと、[熱出力] がどこまで上がり、その後どうなるかを見てください。','Choose [10 min] under [Section] and press [Step] twice. As the rods come out a little, see how far [Thermal power] rises, and what happens next.'],
'load-drop-1':['[1 区間] で [10 分] を選び、[Step] を 2 回押します。負荷を下げると、制御棒を動かさないのに、[熱出力] がどう変わるかを見てください。','Choose [10 min] under [Section] and press [Step] twice. When the load drops, see how [Thermal power] changes even though the rods do not move.'],
'pump-stop-1':['[次のできごとまで] を 3 回押します（2 回目でスクラムします）。スクラムから約 1 時間たっても、熱がどれだけ出て、どこへ行くかを見てください。','Press [Next event] 3 times (the second brings a scram). See how much heat still comes out about an hour after the scram, and where it goes.'],
'xenon-pit-1':['[次のできごとまで] を 4 回押します。止めた後に、制御棒を全部抜いても臨界に届かない時間が、いつ始まり、いつ終わるかを見てください。','Press [Next event] 4 times. See when the reactor can no longer become critical, even with all the rods out, and when it can again.'],
'xenon-day-1':['[1 区間] で [1 時間] を選び、[Step] をくり返し押します。[熱出力] が落ち着いた後も、1 次系の水の温度が、どう動き続けるかを見てください。','Choose [1 h] under [Section] and keep pressing [Step]. See how the temperature of the primary water keeps moving after [Thermal power] has settled.'],
'boron-dilute-1':['[1 区間] で [10 分] を選び、[Step] を 2 回押します。ホウ素を薄めた後に変わっているのが、[熱出力] か、1 次系の水の温度かを見てください。','Choose [10 min] under [Section] and press [Step] twice. After the boron is diluted, see which has changed: [Thermal power], or the temperature of the primary water.'],
'startup-approach-1':['[次のできごとまで] を 4 回押します。制御棒を抜くたびに、[中性子の倍率] と、臨界になる棒の位置の見込みが、どう変わるかを見てください。','Press [Next event] 4 times. Each time the rods come out, see how [Neutron multiple] and the estimated rod position for criticality change.'],
'startup-critical-1':['[次のできごとまで] を 3 回押します（2 回目で臨界に届きます）。その後、中性子がどこまで増え、何がそれを止めるかを見てください。','Press [Next event] 3 times (the second reaches criticality). See how far the neutrons grow after that, and what stops them.'],
'auto-step-1':['[1 区間] で [10 分] を選び、[Step] を 2 回押します。負荷を下げると、制御棒が自動でどちらへ動き、[1 次系の温度] が目標にどれだけ近づくかを見てください。','Choose [10 min] under [Section] and press [Step] twice. When the load drops, see which way the rods move by themselves, and how close [Primary temp.] comes to its target.'],
'auto-night-1':['[次のできごとまで] を 4 回押してから、図の上で [波形]・[自動の調整]・[1 日] を選びます。夜と朝に、制御棒の位置と水の温度が、どう動いたかを見てください。','Press [Next event] 4 times, then choose [Waveform], [Rod control] and [1 day] above the figure. See how the rods and the water temperature moved through the night and the morning.'],
'bwr-steady-1':['[流量] か [制御棒] を動かしてから、[次のできごとまで] を押します。[泡の割合] と [熱出力] が、どう変わるかを見てください。','Move [Flow] or [Rods], then press [Next event]. See how [Void fraction] and [Thermal power] change.'],
'bwr-flow-1':['[1 区間] で [10 分] を選び、[Step] を 2 回押します。流量を下げると、制御棒を動かさないのに、[泡の割合] と [熱出力] がどう変わるかを見てください。','Choose [10 min] under [Section] and press [Step] twice. When the flow drops, see how [Void fraction] and [Thermal power] change even though the rods do not move.'],
'bwr-valve-1':['[次のできごとまで] を 2 回押します。蒸気の出口を絞ると、[原子炉の圧力]・[泡の割合]・[熱出力] が、それぞれどちらへ動くかを見てください。','Press [Next event] twice. As the steam outlet narrows, see which way [Reactor pressure], [Void fraction] and [Thermal power] each move.'],
'bwr-void-1':['ボイド係数を正にした、仮の原子炉です。[次のできごとまで] を 2 回押し、制御棒をわずかに抜くと、[泡の割合] と [熱出力] がどうなるかを見てください。','In this hypothetical reactor with a positive void coefficient, press [Next event] twice. See what [Void fraction] and [Thermal power] do when the rods come out just a little.'],
};
