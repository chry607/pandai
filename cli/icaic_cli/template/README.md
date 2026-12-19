This folder was made by `icaic task new`. It is an example (binary classification on a CSV) that
you replace with your own task; see the coach guide for the contract.

Still to add before `icaic task test` passes:

    data/public/                 training data students download (here: train.csv)
    data/public/dev/inputs/      a labelled dev split, for the students' check.py
    data/public/dev/labels/
    data/private/{prevalidation,validation,test}/{inputs,labels}/

Keep your data generator and its seeds OUTSIDE this folder: anyone with the seeds can rebuild
the hidden splits. Delete this README when you are done (or keep it: students never see it).
