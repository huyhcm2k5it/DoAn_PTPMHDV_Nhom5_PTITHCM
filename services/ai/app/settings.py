from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AI_")

    docs_enabled: bool = True
    rules_version: str = ""
    faq_version: str = ""
    encoder_version: str = ""
