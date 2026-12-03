import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "ratioLow", "label": "碳氮比下限", "type": "number", "unit": "", "min": 1, "max": 100, "step": 0.1},
  {"key": "ratioHigh", "label": "碳氮比上限", "type": "number", "unit": "", "min": 1, "max": 100, "step": 0.1},
  {"key": "waterLow", "label": "含水率下限", "type": "number", "unit": "%", "min": 0, "max": 100, "step": 0.1},
  {"key": "waterHigh", "label": "含水率上限", "type": "number", "unit": "%", "min": 0, "max": 100, "step": 0.1},
  {"key": "carbonCap", "label": "本班碳料领用上限", "type": "number", "unit": "kg", "min": 0, "max": 1000, "step": 0.01},
  {"key": "nitrogenCap", "label": "本班氮料领用上限", "type": "number", "unit": "kg", "min": 0, "max": 1000, "step": 0.01},
]

export const scenarios: Scenario[] = [
  {"name": "上午常规试配", "description": "保持较宽的练习区间，优先少补料。", "values": {"ratioLow": 24, "ratioHigh": 30, "waterLow": 55, "waterHigh": 64, "carbonCap": 10, "nitrogenCap": 8}},
  {"name": "干料短缺", "description": "碎纸屑最多领 0.35 kg，复核能否达到同一配比。", "values": {"ratioLow": 24, "ratioHigh": 30, "waterLow": 55, "waterHigh": 64, "carbonCap": 0.35, "nitrogenCap": 8}},
  {"name": "紧区间复核", "description": "范围收紧，观察碳氮和含水约束是否要求同时使用两种补料。", "values": {"ratioLow": 26, "ratioHigh": 27, "waterLow": 55, "waterHigh": 61, "carbonCap": 10, "nitrogenCap": 8}},
]
