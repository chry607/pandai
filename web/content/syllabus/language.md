# Natural Language Processing, Speech, and Audio

Text and sound. For both, a linear model on simple features is a baseline you can have in five minutes, and a pretrained transformer is what usually wins.

## Text preprocessing and tokenization
A model reads numbers. A **tokenizer** cuts the text into pieces and looks each one up.

- **Words** are easy to read, but unknown ones are lost. **Characters** are never unknown and make long sequences. **Subwords** (BPE, WordPiece) lie between: common words stay whole, rare ones are cut up.
- Always use the tokenizer that belongs to the pretrained model.
- **Padding** makes a batch rectangular, the **attention mask** says what is real. Pad each batch to its own longest text, not to the model's maximum.
- **Too long?** Cut off the end, keep the start and the end, or use overlapping windows and combine the results.
- Clean with care. Lowercasing and removing punctuation helps word counts and hurts transformers.
- **Sentence tokenization** splits at full stops, and "Dr. Cruz" shows why that needs a tool: `nltk` or spaCy's `sentencizer`.
- **Sequence length** drives the cost. Look at the distribution of token counts, and cover 95 to 99% of the texts, not the longest one. **Masking** then covers the filling.

```python
from tokenizers import Tokenizer, models, pre_tokenizers, trainers

texts = ["sumakay ako ng jeep papuntang Diliman", "sumakay kami ng tren", "ang jeep ay puno", "papunta kami sa Diliman"] * 20
tokenizer = Tokenizer(models.BPE(unk_token="[UNK]"))
tokenizer.pre_tokenizer = pre_tokenizers.Whitespace()
tokenizer.train_from_iterator(texts, trainers.BpeTrainer(vocab_size=80, special_tokens=["[PAD]", "[UNK]"]))
tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")

for e in tokenizer.encode_batch(["sumakay sila ng jeep", "papunta"]):
    print(e.tokens, e.attention_mask)
```

**Watch out.** Unicode has several ways to write "ñ". `unicodedata.normalize("NFC", text)` makes them equal.

More: [Tokenizers](https://huggingface.co/docs/tokenizers)

## Text representations
Turn a text into a vector whose distance to others means something.

- **TF-IDF** counts words and weighs rare ones more. With character n-grams it survives typos. Still a strong baseline.
- **Word vectors** (word2vec, fastText): one vector per word, whatever the sentence. **Contextual** encoders (BERT and its relatives) give "bank" another vector by the river.
- **Sentence encoders** are trained so that the cosine similarity of two sentences is their likeness in meaning.
- From token vectors to a text vector: the mean over real tokens is a safe choice.
- **Bag-of-words** counts and forgets the order. Word vectors are **static embeddings**, BERT's are **contextual embeddings**.
- **Similarity measures**: cosine for directions, dot product when the length means something, Jaccard for sets of words.

```python
from sklearn.feature_extraction.text import TfidfVectorizer

texts = ["the driver was very kind", "the drivers were kindd", "the food was cold", "traffic on EDSA again"]
for name, vectorizer in [("words", TfidfVectorizer()), ("letters", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5)))]:
    X = vectorizer.fit_transform(texts)
    print(f"{name:8}", (X @ X.T).toarray()[0].round(2))  # likeness to the first text
```

**Watch out.** BERT's raw first-token vector, without fine-tuning, is a poor sentence vector. Use a model trained for similarity, or the mean.

More: [Text features in scikit-learn](https://scikit-learn.org/stable/modules/feature_extraction.html), [Sentence Transformers](https://www.sbert.net/)

## Text classification and sequence labeling
A label for the whole text (topic, sentiment), or one for each token (names, parts of speech).

- **Baseline**: TF-IDF of words and letters with logistic regression. Then fine-tune an encoder with a learning rate near $2 \cdot 10^{-5}$ for 2 to 4 epochs.
- **BIO tags** mark spans: B begins one, I is inside, O is outside. "Quezon City" is `B-PLACE I-PLACE`. A CRF, or a rule at the end, forbids impossible orders such as O before I.
- **Alignment**: the tokenizer cuts words into pieces. Label the first piece, give the others −100 so that the loss skips them, and map back with the offsets.
- Score spans, not tokens: half a name is wrong.
- **Document classification** of long texts: predict per window, then average. **Class imbalance** is the rule here: use macro F1 for the **evaluation**, and weights or a threshold per class.

```python
import numpy as np

TAGS = ["O", "B", "I"]

def spans(tags):
    """[(start, end)] of the names in a BIO sequence."""
    found, start = [], None
    for i, tag in enumerate([*tags, "O"]):
        if tag != "I" and start is not None:
            found.append((start, i))
            start = None
        if tag == "B":
            start = i
    return found

def decode(scores):
    """The best sequence in which I never follows O (Viterbi)."""
    allowed = np.array([[0, 0, -np.inf], [0, 0, 0], [0, 0, 0]])  # from O, B, I
    best, back = scores[0] + [0, 0, -np.inf], []
    for row in scores[1:]:
        paths = best[:, None] + allowed
        back.append(paths.argmax(0))
        best = paths.max(0) + row
    path = [int(best.argmax())]
    for pointers in reversed(back):
        path.append(int(pointers[path[-1]]))
    return [TAGS[i] for i in reversed(path)]

words = "sumakay ako sa Quezon City kahapon".split()
scores = np.log([[.9, .05, .05], [.9, .05, .05], [.8, .1, .1], [.5, .4, .1], [.1, .1, .8], [.9, .05, .05]])
print([TAGS[i] for i in scores.argmax(1)], "->", decode(scores), [" ".join(words[a:b]) for a, b in spans(decode(scores))])
```

**Watch out.** Texts by one author, or near copies of one text, on both sides of the split make the validation score too good.

More: [Token classification](https://huggingface.co/docs/transformers/tasks/token_classification)

## Pretrained text encoders
An encoder such as **BERT** reads the whole text at once and gives each token a vector that depends on its neighbours. It has learnt from hidden words: 15% of the tokens are masked, and it must say what they were.

- **Relatives**: RoBERTa (better trained), DistilBERT (smaller), DeBERTa (often the strongest), XLM-RoBERTa (a hundred languages, Filipino among them).
- **From tokens to one vector**: the first token `[CLS]` after fine-tuning, or the mean over the real tokens.
- **Fine-tuning**: a new last layer, a learning rate of $10^{-5}$ to $5 \cdot 10^{-5}$, 2 to 4 epochs, some warm-up.
- **Frozen**: compute the vectors once and train a linear model on them. A strong baseline within minutes.
- **Long texts**: most encoders stop at 512 tokens. Cut into overlapping windows and combine the predictions.

```python
import torch
from transformers import BertConfig, BertForSequenceClassification

torch.manual_seed(0)
# In a contest: AutoModelForSequenceClassification.from_pretrained(folder, num_labels=2, local_files_only=True)
model = BertForSequenceClassification(BertConfig(
    vocab_size=50, hidden_size=32, num_hidden_layers=2, num_attention_heads=2, intermediate_size=64, num_labels=2))
x = torch.randint(5, 50, (256, 12))
x[::2, 6] = 7  # half of the texts hold token 7
y = (x == 7).any(1).long()
opt = torch.optim.AdamW(model.parameters(), 3e-3)
for _ in range(60):
    out = model(input_ids=x, attention_mask=torch.ones_like(x), labels=y)
    opt.zero_grad()
    out.loss.backward()
    opt.step()
print("loss", round(out.loss.item(), 3))
states = model.eval().bert(input_ids=x[:3]).last_hidden_state
print("one vector per token", tuple(states.shape), "and per text", tuple(states.mean(1).shape))
```

**Watch out.** Always pass the attention mask when texts are padded. Without it the padding is read as text, and the score depends on the batch.

More: [BERT](https://arxiv.org/abs/1810.04805), [Text classification with Transformers](https://huggingface.co/docs/transformers/tasks/sequence_classification)

## Language modeling
Learn how likely a text is. A **causal** (*autoregressive*) model predicts the next token from those before it, as GPT does. A **masked** one predicts hidden tokens from both sides, as BERT does.

- **Perplexity** is $\exp(\text{mean cross-entropy per token})$: how many equally likely tokens it hesitates between. Compare it only between models with the same tokenizer.
- **Decoding**: greedy is quick, beam search suits translation, sampling suits open text.
- **Autoregressive objectives** give models that write, **masked objectives** models that understand. Both need nothing but text.
- **As a tool**: the perplexity of a text finds odd, garbled or machine-made sentences, and the likelier of two spellings is usually the right one.
- An **n-gram** model counts instead of learning. With smoothing it is a baseline in ten lines, as here.

```python
import math
from collections import Counter

train = "ang jeep ay puno . ang tren ay puno . ang jeep ay mabagal .".split()
pairs, singles, V = Counter(zip(train, train[1:])), Counter(train), len(set(train))

def p(word, before):  # add-one smoothing: an unseen pair is unlikely, not impossible
    return (pairs[before, word] + 1) / (singles[before] + V)

def perplexity(text):
    words = text.split()
    return math.exp(-sum(math.log(p(b, a)) for a, b in zip(words, words[1:])) / (len(words) - 1))

for text in ("ang tren ay mabagal .", "mabagal ang puno ay ."):
    print(round(perplexity(text), 1), text)
```

**Watch out.** An unseen token gets probability 0 without smoothing, and the perplexity becomes infinite. Keep some probability for the unknown.

More: [Language modeling with Transformers](https://huggingface.co/docs/transformers/tasks/language_modeling), [Speech and Language Processing](https://web.stanford.edu/~jurafsky/slp3/)

## Encoder-decoder models
The **encoder** reads the whole input, the **decoder** writes the output one token at a time and looks back at the input through **cross-attention**: its queries come from the output so far, its keys and values from the encoder.

- **Uses**: machine translation, summaries, correcting text, speech to text (Whisper), describing pictures. The input may be of any kind; only the encoder changes.
- **Models**: T5 and BART for text, mBART and NLLB for translation between many languages.
- **Teacher forcing**: in training the decoder gets the right previous token. In use it gets its own, so early mistakes carry on.
- **Generating**: beam search suits translation, where there is nearly one right answer. Set a maximum length, and forbid repeated phrases if they appear.
- **Scores**: BLEU and chrF for translation, ROUGE for summaries.

```python
import torch
from transformers import T5Config, T5ForConditionalGeneration

torch.manual_seed(0)
model = T5ForConditionalGeneration(T5Config(
    vocab_size=20, d_model=64, d_kv=16, d_ff=128, num_layers=2, num_heads=4, dropout_rate=0.0,
    pad_token_id=0, eos_token_id=1, decoder_start_token_id=0))
opt = torch.optim.AdamW(model.parameters(), 3e-3)
for _ in range(400):  # the "translation": the same tokens in reverse
    x = torch.randint(2, 20, (64, 5))
    loss = model(input_ids=x, labels=torch.cat([x.flip(1), torch.ones(64, 1, dtype=torch.long)], 1)).loss
    opt.zero_grad()
    loss.backward()
    opt.step()
x = torch.tensor([[3, 9, 4, 17, 5]])
print("loss", round(loss.item(), 3), x[0].tolist(), "→", model.eval().generate(x, max_new_tokens=6, num_beams=2)[0, 1:].tolist())
```

**Watch out.** Set the labels of padding to −100. Otherwise the model is rewarded for writing padding.

More: [Translation](https://huggingface.co/docs/transformers/tasks/translation), [Summarization](https://huggingface.co/docs/transformers/tasks/summarization)

## Retrieval and semantic search
Given a question, find the texts that answer it.

- **Sparse** retrieval (BM25) matches words: names, numbers, codes. **Dense** retrieval compares embeddings: it finds other words for the same thing. Together they are better than either.
- **Combine rankings** without fiddling with scales: reciprocal rank fusion, $\sum 1/(60 + \text{rank})$.
- **Rerank** the best 50 with a cross-encoder, which reads question and text together. It is slow and much more precise.
- **Scores**: recall@k (is it among the first k?), MRR (how early is the first hit?), nDCG (is the order good?).
- **Embeddings** of all documents are computed once; at question time one matrix product gives the **similarity** to each. That is semantic search.
- **Retrieval evaluation** needs questions with known answers. Fifty written by hand are enough to compare two systems.

```python
import numpy as np
from sklearn.feature_extraction.text import CountVectorizer

texts = ["Take the jeep from Philcoa to the Oval", "The library opens at eight", "Jeep fare is thirteen pesos",
         "Enrolment starts in January at the registrar", "The Oval is closed to cars on Sunday"]
vectorizer = CountVectorizer(stop_words="english")
tf = vectorizer.fit_transform(texts).toarray()

def bm25(question, k1=1.5, b=0.75):
    df = (tf > 0).sum(0)
    idf = np.log(1 + (len(texts) - df + 0.5) / (df + 0.5))
    length = tf.sum(1, keepdims=True)
    weight = idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * length / length.mean()))
    return weight @ vectorizer.transform([question]).toarray()[0]

scores = bm25("how much is the jeep fare")
print([texts[i] for i in scores.argsort()[::-1][:2]])
```

**Watch out.** Cut long documents into overlapping passages of a few hundred tokens. One vector for ten pages means nothing in particular.

More: [Retrieve and rerank](https://www.sbert.net/examples/sentence_transformer/applications/retrieve_rerank/README.html)

## Audio and signal representations
Sound is a list of numbers: 16,000 or 44,100 of them a second. Models rarely read them directly.

- The **sampling rate** sets the highest frequency you can keep: half of it (*Nyquist*). Filter before you throw samples away, or high tones come back as low ones.
- **Spectrogram**: cut the signal into overlapping frames of about 25 ms and transform each. Time runs one way, frequency the other.
- **Mel** spectrograms space the frequencies as we hear them, and a logarithm does the same for loudness. They are pictures: an image model works on them.
- Bring all clips to one rate, one channel and one loudness.
- **Waveforms** are the raw numbers. **Framing** cuts them into short overlapping pieces in which the sound hardly changes, and **Fourier transforms** say which frequencies each frame holds.
- **Normalization**: the log-mel values per clip or per band to mean 0 and deviation 1.

```python
import numpy as np
import torch
from scipy.io import wavfile
from scipy.signal import resample_poly
from torchaudio.transforms import MelSpectrogram

rate = 44_100
t = np.arange(rate) / rate
wavfile.write("tone.wav", rate, (0.5 * np.sin(2 * np.pi * 440 * t) * 32767).astype(np.int16))

rate, wave = wavfile.read("tone.wav")  # whole numbers for 16-bit files
wave = resample_poly(wave / 32768, 160, 441)  # to 16 kHz, with the filter that belongs to it
spectrum = np.abs(np.fft.rfft(wave))
print("loudest tone", spectrum.argmax(), "Hz")
mel = MelSpectrogram(16_000, n_fft=400, hop_length=160, n_mels=80)(torch.tensor(wave, dtype=torch.float32))
print(tuple(torch.log(mel + 1e-6).shape), "80 bands, a column every 10 ms")
```

**Watch out.** Read files with `scipy.io.wavfile`. `torchaudio.load` needs TorchCodec, which is not on the contest's list. And check the rate: a model for 16 kHz hears a 44.1 kHz file at a third of its speed.

More: [Audio transforms](https://docs.pytorch.org/audio/stable/transforms.html), [scipy.signal](https://docs.scipy.org/doc/scipy/reference/signal.html)

## Speech and audio models
Recognize words, speakers, birds or broken machines. The models are usually given; the work is in the input and what you do with the output.

- **Whisper** writes down speech in many languages and expects 30-second pieces at 16 kHz. **wav2vec 2.0** and its relatives give features to fine-tune with little data. **CLAP** compares sound with text.
- **CTC** lets a network emit one symbol per frame, blanks included, without knowing where each letter is. Decoding merges repeats, then drops blanks.
- **Word error rate**: words inserted, deleted or changed, divided by the words in the truth. Bring both sides to one spelling first (case, punctuation, numbers).
- Long recordings: cut at silences, and overlap the pieces.
- **SpecAugment** hides bands of time and frequency, which is the usual augmentation.
- **Practical use of models such as Whisper**: they come through `transformers`' `pipeline` or model classes. **Qwen-Audio** and **Voxtral** take sound *and* a question in text, and answer in text. Any of them can be used only when provided in the contest environment, so read the problem's data folder first.

```python
import numpy as np

def ctc_decode(frames, alphabet="-abjepn"):
    """The best symbol of each frame, repeats merged, blanks ("-") dropped."""
    best = frames.argmax(1)
    keep = np.r_[True, best[1:] != best[:-1]] & (best != 0)
    return "".join(alphabet[i] for i in best[keep])

def wer(truth, heard):
    a, b = truth.lower().split(), heard.lower().split()
    d = np.arange(len(b) + 1)
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            row.append(min(d[j] + 1, row[-1] + 1, d[j - 1] + (x != y)))
        d = row
    return d[-1] / len(a)

symbols = "jj-ee-e-pp"
print(ctc_decode(np.eye(7)[["-abjepn".index(c) for c in symbols]]), wer("sumakay ako ng jeep", "Sumakay ako jeep na"))
```

**Watch out.** On silence, speech models invent sentences. Find the parts with speech first, or drop pieces with a low likelihood.

More: [Speech recognition with Transformers](https://huggingface.co/docs/transformers/tasks/asr)
