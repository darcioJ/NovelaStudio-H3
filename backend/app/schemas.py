from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class SceneTake(BaseModel):
    ordem: int = Field(ge=1)
    tipo_workflow: Literal["I2V_FirstFrame", "I2V_FirstLastFrame", "Omni_Ref2VA_Audio", "Text2Video"]
    titulo: str
    prompt_visual: str
    fala_ptbr: str | None = None
    personagem_falante: str | None = None
    referencias_sugeridas: list[str] = Field(default_factory=list)
    movimento: Literal["fixo/guan", "baixo", "medio", "alto"]
    duracao_estimada_s: float = Field(gt=0)

    @field_validator("referencias_sugeridas")
    @classmethod
    def valid_reference_slots(cls, values: list[str]) -> list[str]:
        if any(value not in {f"@image{i}" for i in range(1, 10)} for value in values):
            raise ValueError("Referências devem usar slots @image1 até @image9.")
        return values
