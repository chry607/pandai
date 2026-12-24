# Computer Vision

Pictures and video. Nearly every good solution starts from a pretrained model, so the work is in the data, the resolution and the last few percent.

## Image fundamentals
A picture is an array of height × width × channels, 0 to 255. Know what the numbers mean before a model sees them.

- **Colour spaces**: RGB for models; HSV separates the colour from the brightness; grey when colour says nothing. OpenCV reads **BGR**, everything else RGB.
- **Color spaces** differ in what they separate: use HSV or Lab when the light changes and the colour matters.
- **Resizing** and **resolution**: twice the side is four times the time. Small objects need it, scenes don't. Keep the proportions and pad, or accept some stretching. Shrink with area interpolation.
- **Normalization**: divide by 255, then subtract the mean and divide by the deviation of the data the model was pretrained on.
- **Common image formats**: PNG keeps every pixel (use it for masks), JPEG is small and blurs edges, 16-bit TIFF or DICOM hold more than 255 levels. Phone photos may carry a rotation in their EXIF data.

```python
import cv2
import numpy as np

picture = np.zeros((60, 100, 3), np.uint8)          # height, width, channels
picture[:, 50:] = (0, 0, 255)                        # red, in OpenCV's order: blue, green, red
file = cv2.imencode(".png", picture)[1]
bgr = cv2.imdecode(file, cv2.IMREAD_COLOR)
rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
print("the same pixel", bgr[0, 80].tolist(), rgb[0, 80].tolist())

def fit(im, side=64):
    """Resize without stretching, then pad to a square."""
    h, w = im.shape[:2]
    s = side / max(h, w)
    small = cv2.resize(im, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    out = np.zeros((side, side, 3), np.uint8)
    out[: small.shape[0], : small.shape[1]] = small
    return out

x = fit(rgb).astype("float32") / 255
x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]  # ImageNet's mean and deviation
print("for the model", x.transpose(2, 0, 1).shape, "as channels, height, width")
```

**Watch out.** NumPy says (height, width), OpenCV's `resize` wants (width, height). With square pictures the mistake stays hidden.

More: [OpenCV](https://docs.opencv.org/4.x/), [Images in scikit-image](https://scikit-image.org/docs/stable/user_guide/index.html)

## Convolutional layers
A kernel is a small table of weights. It slides over the picture and answers at each place how well the place fits it. The answers form a **feature map**, one per kernel.

- **Size**: $\lfloor (n + 2p - k)/s \rfloor + 1$. With $k = 3$, padding 1 and stride 1 the size stays; stride 2 halves it.
- **Weights**: $(k \cdot k \cdot c_{in} + 1) \cdot c_{out}$, whatever the size of the picture.
- **Receptive field**: each layer adds $(k - 1)$ times the product of the strides before it. Two 3 × 3 layers see as far as one 5 × 5, with fewer weights.
- **Pooling** takes the maximum or mean of each small area: smaller maps, and less dependence on the exact position.
- **Residual blocks** add the input to the output, $x + f(x)$, so the gradient has a direct way back. That is what made networks of 50 and more layers trainable.

```python
import torch
from torch import nn
from torch.nn import functional as F

picture = torch.zeros(1, 1, 7, 7)
picture[..., 3:] = 1  # dark on the left, bright on the right
sobel = torch.tensor([[-1.0, 0, 1], [-2, 0, 2], [-1, 0, 1]])[None, None]
print(F.conv2d(picture, sobel)[0, 0, 0])  # answers only where the edge is

layers = [(7, 2), (3, 2), (3, 1), (3, 1), (3, 2), (3, 1)]  # kernel, stride
field, jump = 1, 1
for k, s in layers:
    field += (k - 1) * jump
    jump *= s
print("one output sees", field, "pixels; outputs lie", jump, "apart")
net = nn.Sequential(*[nn.Conv2d(1, 1, k, s, k // 2) for k, s in layers])
print("224 →", net(torch.zeros(1, 1, 224, 224)).shape[-1])
```

**Watch out.** What you look for must fit into the receptive field. A network that sees 40 pixels can't recognize a face of 200.

More: [Convolution arithmetic](https://github.com/vdumoulin/conv_arithmetic), [Deep residual learning](https://arxiv.org/abs/1512.03385)

## Image classification
One label, or several, for a whole picture. Take a pretrained backbone, replace the last layer, fine-tune.

- **Little time**: compute the backbone's features once, and train logistic regression on them.
- **More time**: train the new layer first, then everything with a small learning rate and augmentation.
- ResNet and EfficientNet are quick and forgiving; ConvNeXt and ViT are stronger with more data.
- **Mixup** and **CutMix** blend two pictures and their labels, and help when classes are easy to confuse.
- Look at the confusion matrix. Two classes mixed up often means labels that are mixed up.
- **Pipelines** have the same steps each time: load, resize, augment, normalize, backbone, new last layer. **Transfer learning** from pretrained encoders such as ResNet or ViT is the starting point, not an improvement for later.
- **Error analysis**: sort the validation pictures by loss and look at the first fifty.

```python
import torch
from torch import nn
from torchvision.models import resnet18

torch.manual_seed(0)
model = resnet18(weights=None)  # in a contest: load_state_dict(torch.load("data/public/resnet18.pt"))
model.fc = nn.Linear(model.fc.in_features, 5)

for p in model.parameters():
    p.requires_grad = False
for part in (model.layer4, model.fc):  # the last stage and the new layer
    for p in part.parameters():
        p.requires_grad = True
optimizer = torch.optim.AdamW([
    {"params": model.layer4.parameters(), "lr": 1e-4},
    {"params": model.fc.parameters(), "lr": 1e-3},
])
x, y = torch.randn(8, 3, 128, 128), torch.randint(0, 5, (8,))
loss = nn.functional.cross_entropy(model(x), y, label_smoothing=0.1)
loss.backward()
optimizer.step()
print("trained weights", sum(p.numel() for p in model.parameters() if p.requires_grad))
```

**Watch out.** Batch norm layers that you froze still update their running means in `train()` mode. Put them into `eval()` when batches are small.

More: [Torchvision models](https://docs.pytorch.org/vision/stable/models.html)

## Object detection
Find every object: a box, a class and a confidence for each.

- **Overlap**: intersection over union, $\text{IoU} = |A \cap B| \,/\, |A \cup B|$. A box counts as found when its IoU is above a threshold, often 0.5.
- **Non-maximum suppression** removes duplicates: keep the most confident box, drop those that overlap it, repeat. Do it per class.
- **mAP**: the area under the precision-recall curve, averaged over classes and often over thresholds. It judges the order of the confidences, so send in unsure boxes too.
- Two-stage detectors (Faster R-CNN) are accurate, one-stage ones (RetinaNet, FCOS, SSD) quick.
- For small objects, cut the picture into overlapping tiles and merge the boxes.
- **Bounding boxes** are predicted as corrections to a grid or to *anchor* boxes.
- **Practical use of YOLO**: one pass over a grid, very quick, good for video. Its usual library isn't on the contest's list; torchvision's detectors are. **DETR-style models** are transformers that output a fixed set of boxes and need neither anchors nor suppression.

```python
import torch
from torchvision.ops import batched_nms, box_iou

boxes = torch.tensor([[10, 10, 60, 60], [12, 8, 62, 58], [100, 40, 140, 90], [14, 12, 58, 64]], dtype=torch.float32)
scores, classes = torch.tensor([0.9, 0.8, 0.7, 0.6]), torch.tensor([0, 0, 0, 1])
print(box_iou(boxes[:1], boxes).round(decimals=2))
print("kept", batched_nms(boxes, scores, classes, iou_threshold=0.5).tolist())  # another class is no duplicate
```

**Watch out.** Boxes come as corners (x1, y1, x2, y2), corner and size (x, y, w, h) or centre and size, in pixels or shares. Draw one before you train.

More: [Operators for detection](https://docs.pytorch.org/vision/stable/ops.html)

## Image segmentation
A label for every pixel. **Semantic** segmentation names the kind, **instance** segmentation also tells two cars apart, **panoptic** does both.

- **U-Net**: shrink to understand, grow again to place, with connections that carry the detail across. A pretrained backbone as its first half helps a lot.
- **Losses**: cross-entropy for each pixel plus **Dice**, $1 - \dfrac{2|A \cap B|}{|A| + |B|}$, which doesn't drown small objects in background.
- **Metrics**: IoU and Dice for regions, boundary F1 or Hausdorff distance for edges.
- Afterwards: choose the threshold on validation data, fill holes, remove specks.
- Classic tools still help: Otsu's threshold, connected components, watershed for touching objects.
- **U-Net-style models** are still the standard for small data. **Pixel-wise losses** treat each pixel as a classification. IoU and Dice are **overlap metrics**: $\text{Dice} = 2\,\text{IoU} / (1 + \text{IoU})$, so they rank single pictures alike.

```python
import numpy as np
from scipy import ndimage
from skimage.feature import peak_local_max
from skimage.filters import threshold_otsu
from skimage.segmentation import watershed

yy, xx = np.mgrid[:100, :100]
truth = ((yy - 50) ** 2 + (xx - 35) ** 2 < 400) | ((yy - 50) ** 2 + (xx - 66) ** 2 < 400)  # two cells that touch
image = truth * 0.6 + np.random.default_rng(0).normal(0.2, 0.1, truth.shape)

mask = ndimage.gaussian_filter(image, 1.5)
mask = mask > threshold_otsu(mask)
print("Dice", round(2 * (mask & truth).sum() / (mask.sum() + truth.sum()), 3), "pieces", ndimage.label(mask)[1])
depth = ndimage.distance_transform_edt(mask)
seeds = np.zeros(mask.shape, int)
seeds[tuple(peak_local_max(depth, min_distance=12, labels=mask.astype(int)).T)] = [1, 2]
print("after watershed", np.unique(watershed(-depth, seeds, mask=mask)).size - 1)
```

**Watch out.** Resize masks with nearest-neighbour interpolation. Any other invents classes between the classes.

More: [Segmentation in scikit-image](https://scikit-image.org/docs/stable/user_guide/tutorial_segmentation.html), [U-Net](https://arxiv.org/abs/1505.04597)

## Image augmentation
Show the network changes that don't change the answer, and it learns to ignore them.

- **Geometric**: crop, flip, rotate, scale. **Photometric**: brightness, contrast, blur, noise, compression.
- **Label consistency**: a mirrored cat is a cat; a mirrored "b" is a "d". A crop may cut the object away. Boxes, masks and keypoints must move with the picture.
- **Mix-based**: **Mixup** blends two pictures and their labels, **CutMix** pastes a piece of one into the other and mixes the labels by area. Good for classification when training is long enough.
- **Strength**: start with flips and random crops, add more while the training score stays above the validation score.
- **Test-time augmentation**: average the predictions for the picture and its mirror image. Cheap, and usually a small gain.

```python
import albumentations as A
import cv2
import numpy as np

picture = np.full((120, 160, 3), 230, np.uint8)
cv2.rectangle(picture, (30, 40), (80, 90), (200, 30, 30), -1)
mask = (picture[:, :, 0] == 200).astype(np.uint8)

change = A.Compose([
    A.HorizontalFlip(p=0.5),
    A.Affine(rotate=(-15, 15), scale=(0.9, 1.1), p=1),
    A.RandomBrightnessContrast(p=0.5),
    A.Normalize(mean=(0.485, 0.456, 0.406), std=(0.229, 0.224, 0.225)),  # what ImageNet models expect
], seed=0)
out = change(image=picture, mask=mask)
print(out["image"].shape, out["image"].dtype, "object pixels", mask.sum(), "->", out["mask"].sum())
```

**Watch out.** Look at twenty augmented pictures with their labels. Most augmentation bugs are visible at once, and never show up as an error.

More: [Albumentations](https://albumentations.ai/docs/), [mixup](https://arxiv.org/abs/1710.09412)

## Vision-language encoders
Two encoders, one for pictures and one for texts, trained on pairs from the web so that a picture and its caption get nearly the same vector. **CLIP** is the best-known one.

- **Training**: in a batch of $n$ pairs, each picture must find its own caption among all $n$, and each caption its picture: cross-entropy in both directions on the matrix of similarities.
- **Zero-shot classification**: write one sentence per class, "a photo of a jeepney", and take the class whose vector is closest. No training pictures needed.
- **Prompts matter**: average the vectors of several wordings per class.
- **Retrieval**: store all picture vectors, normalized, and find a text's nearest ones with a matrix product.
- **With labels**: a logistic regression on the picture vectors is quick and usually far better than zero-shot.

```python
import torch
from torch.nn import functional as F

torch.manual_seed(0)
meaning = torch.randn(6, 16)  # what each of six pairs is about
pictures = F.normalize(meaning + 1.2 * torch.randn(6, 16), dim=1)
texts = F.normalize(meaning + 1.2 * torch.randn(6, 16), dim=1)

scale = 1 / 0.07  # the temperature, learnt in CLIP
logits = scale * pictures @ texts.T
target = torch.arange(6)
loss = (F.cross_entropy(logits, target) + F.cross_entropy(logits.T, target)) / 2
print("CLIP loss", round(loss.item(), 3))
print("each picture's best text", logits.argmax(1).tolist())
print("zero-shot probabilities of picture 0", logits[0].softmax(0).round(decimals=2).tolist())
```

**Watch out.** Similarities between pictures and texts are low even for good matches, about 0.3 for CLIP. Compare them with each other, never with a fixed threshold from elsewhere.

More: [CLIP](https://arxiv.org/abs/2103.00020), [CLIP in Transformers](https://huggingface.co/docs/transformers/model_doc/clip)

## Generative vision
Learn what pictures of a kind look like, and make new ones.

- **VAE**: a smooth code, somewhat blurred pictures. **GAN**: sharp ones, unstable training, and it may forget kinds (*mode collapse*). **Diffusion**: remove noise step by step; the best pictures, slow to sample.
- **Conditioning**: give a label, a text or another picture as an input. *Classifier-free guidance* follows the condition more closely and costs variety.
- **Diffusion training** is simple: add noise of a random strength and learn to predict that noise.
- **Judging** is hard. FID compares feature statistics of real and generated pictures; it needs thousands of them, and says nothing about copying from the training data.
- **GANs** set a generator against a judge that tells real from made. **Variational methods** maximize a bound on the probability of the data.
- **Evaluation limitations**: no number sees everything. Look at random samples, not chosen ones, and at the nearest training picture of each.

```python
import torch
from torch import nn

torch.manual_seed(0)
def real(n):  # "pictures" of two numbers, on a ring
    a = 2 * torch.pi * torch.rand(n)
    return torch.stack([a.cos(), a.sin()], 1) + 0.05 * torch.randn(n, 2)

T = 50
beta = torch.linspace(1e-3, 0.2, T)
keep = torch.cumprod(1 - beta, 0)  # how much of the picture is left after t steps
net = nn.Sequential(nn.Linear(3, 128), nn.SiLU(), nn.Linear(128, 128), nn.SiLU(), nn.Linear(128, 2))
optimizer = torch.optim.Adam(net.parameters(), lr=2e-3)
for step in range(3000):
    x, t, noise = real(256), torch.randint(T, (256,)), torch.randn(256, 2)
    noisy = keep[t, None].sqrt() * x + (1 - keep[t, None]).sqrt() * noise
    loss = ((net(torch.cat([noisy, t[:, None] / T], 1)) - noise) ** 2).mean()
    optimizer.zero_grad()
    loss.backward()
    optimizer.step()

x = torch.randn(1000, 2)  # start from pure noise and walk back
with torch.no_grad():
    for t in reversed(range(T)):
        guess = net(torch.cat([x, torch.full((1000, 1), t / T)], 1))
        x = (x - beta[t] / (1 - keep[t]).sqrt() * guess) / (1 - beta[t]).sqrt()
        x += beta[t].sqrt() * torch.randn_like(x) * (t > 0)
print(f"distance from the middle {x.norm(dim=1).mean():.2f} +- {x.norm(dim=1).std():.2f}")
```

**Watch out.** Put generated pictures into training data only if validation on real ones gets better.

More: [Denoising diffusion probabilistic models](https://arxiv.org/abs/2006.11239)

## Video and temporal vision
Pictures over time. The clip says things no single frame does, and it is far too large to use whole.

- **Sample frames**: 8 to 16 spread over the clip are enough for most labels. For short events, use a sliding window.
- **Baseline**: an image model on each frame, then the mean of the features. Then a GRU or a small transformer over them.
- **Motion**: differences of frames, or *optical flow*, which says where each pixel went.
- **3D convolutions** (R(2+1)D, X3D) look at space and time at once.
- Split by video, never by frame: neighbouring frames are nearly the same picture.
- **Temporal pooling** (mean or maximum over frames) ignores the order; "opening" and "closing" a door then look the same. **Sequence models** over the frames keep it.
- **Computational constraints**: compute frame features once in half precision and store them. Everything after that trains in minutes.

```python
import cv2
import numpy as np

# A square that moves 3 pixels to the right in every frame
rng = np.random.default_rng(0)
texture = rng.integers(0, 255, (30, 30), np.uint8)
frames = np.full((16, 96, 128), 90, np.uint8)
for t in range(16):
    frames[t, 30:60, 10 + 3 * t:40 + 3 * t] = cv2.GaussianBlur(texture, (5, 5), 0)

sampled = frames[np.linspace(0, len(frames) - 1, 4).round().astype(int)]
flow = cv2.calcOpticalFlowFarneback(frames[0], frames[1], None, 0.5, 3, 15, 3, 5, 1.2, 0)
print(sampled.shape, "motion of the square", flow[35:55, 15:35].mean((0, 1)).round(1))
```

**Watch out.** Decoding is the slow part. Read a clip once with `cv2.VideoCapture`, keep the frames you need as small JPEGs or a `uint8` array, and train from those.

More: [Video in OpenCV](https://docs.opencv.org/4.x/dd/d43/tutorial_py_video_display.html), [Video models in torchvision](https://docs.pytorch.org/vision/stable/models.html#video-classification)
