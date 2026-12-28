// 沸騰水型の、定義に書かない定数（設計書 7.2・7.4）。値は SI 単位
import { MPA } from '../units';

/** 圧力が 1 Pa 上がるときに、沸いている水 1 t に入る熱（J）と、蒸気 1 m³ に入る熱（J）。IAPWS-IF97 の、7.03 MPa での値 */
export const WATER_HEAT = 51.4;
export const STEAM_HEAT = 8.78;

/** 計算の範囲の端（PHY-24）。安全弁の圧力と、性質の式が使える下の端（Pa） */
export const SAFETY_PRESSURE = 8.58 * MPA;
export const DEPRESSURIZED = 6 * MPA;
