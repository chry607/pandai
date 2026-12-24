This folder was made by `pandai task new`. It is an example (binary classification on a CSV) that
you replace with your own task. The contract and the workflow are in the guide for problem setters:
https://pandai-alpha.vercel.app/syllabus/coach

Still to add before `pandai task test` passes:

    data/public/                 training data students download (here: train.csv)
    data/public/dev/inputs/      a labelled dev split, for `pandai test`
    data/public/dev/labels/
    data/private/{prevalidation,validation,test}/{inputs,labels}/

Keep your data generator and its seeds OUTSIDE this folder: anyone with the seeds can rebuild
the hidden splits. Delete this README when you are done (or keep it: students never see it).
