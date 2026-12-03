import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "weight", "label": "基料湿重／补料库存", "type": "number", "unit": "kg", "min": 0, "max": 1000, "step": 0.01},
  {"key": "water", "label": "湿基含水率", "type": "number", "unit": "%", "min": 0, "max": 100, "step": 0.1},
  {"key": "carbon", "label": "干基碳含量", "type": "number", "unit": "%", "min": 0, "max": 100, "step": 0.1},
  {"key": "nitrogen", "label": "干基氮含量", "type": "number", "unit": "%", "min": 0, "max": 100, "step": 0.1},
  {"key": "role", "label": "试配角色", "type": "select", "options": ["固定层", "碳料候选", "氮料候选"]},
]

export const seedRecords: Item[] = [
  {"id": "CP01", "name": "叶菜修剪屑", "group": "固定湿层", "values": {"weight": 5, "water": 84, "carbon": 43, "nitrogen": 3.8, "role": "固定层"}, "note": "蔬圃清理后的植物叶片。"},
  {"id": "CP02", "name": "嫩茎碎段", "group": "固定湿层", "values": {"weight": 3, "water": 80, "carbon": 45, "nitrogen": 3.1, "role": "固定层"}, "note": "演练袋先沥去可见水滴后称。"},
  {"id": "CP03", "name": "少量成熟叶片", "group": "固定过渡层", "values": {"weight": 2, "water": 60, "carbon": 46, "nitrogen": 2.5, "role": "固定层"}, "note": "午前修枝时分开密封，含水率恰好六成，可作隔层。"},
  {"id": "CP04", "name": "干叶屑", "group": "固定干层", "values": {"weight": 1.5, "water": 20, "carbon": 48, "nitrogen": 1.0, "role": "固定层"}, "note": "与碎纸屑分袋，单独计重。"},
  {"id": "CP05", "name": "碎纸屑", "group": "备料仓", "values": {"weight": 10, "water": 10, "carbon": 46, "nitrogen": 0.25, "role": "碳料候选"}, "note": "库存量视为本轮允许加料上限。"},
  {"id": "CP06", "name": "嫩草屑", "group": "备料仓", "values": {"weight": 8, "water": 78, "carbon": 45, "nitrogen": 4.5, "role": "氮料候选"}, "note": "备选氮料，可在方案内不使用。"},
]
