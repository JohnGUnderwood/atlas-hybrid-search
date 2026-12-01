import { AzureOpenAIModel } from "./azure_openai";
import { OpenAIModel } from "./openai";
import { MistralModel } from "./mistral";
import { NomicModel } from "./nomic";
import { VoyageAIModel } from "./voyageai";
import { AtlasVoyageModel } from "./atlas";
import { OllamaModel } from "./ollama";
import { NativeModel } from "./native";

const models = {
    azure_openai:AzureOpenAIModel,
    openai:OpenAIModel,
    mistral:MistralModel,
    nomic:NomicModel,
    voyageai:VoyageAIModel,
    ollama:OllamaModel,
    atlas: AtlasVoyageModel,
    native: NativeModel
}

export default models;